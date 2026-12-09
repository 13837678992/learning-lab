#include "runtime.h"
#include "config/logging.h"
#include "esp_random.h"
#include <cinttypes>
#include "output/descriptors.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "nvs.h"
#include <algorithm>
#include <array>
#include <cstdio>
#include <cstring>
#include <vector>

extern "C" {
#include "nimble/nimble_port.h"
#include "nimble/nimble_port_freertos.h"
#include "host/ble_hs.h"
#include "host/ble_store.h"
#include "services/gap/ble_svc_gap.h"
#include "services/gatt/ble_svc_gatt.h"
#include "os/os_mbuf.h"
void ble_store_config_init(void);
}

namespace km {
namespace {
constexpr uint16_t invalid = BLE_HS_CONN_HANDLE_NONE;
constexpr uint8_t macRole = 2;
constexpr const char* keys[]{"keyboard", "mouse", "computer"};
const char* tag = "km-ble";
struct Binding {
    ble_addr_t addr{};
    bool valid = false;
};
struct ReportChar {
    uint16_t value = 0, end = 0, cccd = 0, reference = 0;
    uint8_t id = 0;
    bool input = false;
    Keyboard keys{};
    uint16_t usage = 0;
};
struct Peer {
    uint16_t handle = invalid, map = 0, serviceEnd = 0, protocol = 0;
    bool started = false, working = false;
    uint8_t buttons = 0;
    std::vector<ReportChar> reports;
    size_t index = 0;
    HidMap parser;
    std::vector<uint8_t> mapBytes;
};
Peer peers[2];
Binding bindings[3];
Config settings;
nvs_handle_t store;
uint8_t addressType;
int connecting = -1;
int passkeyHandle = -1;
bool synced = false;
int allowedRole = -1;
int manualRole = -1;
int64_t pairUntil = 0;
int64_t retryAt[2]{};
ble_npl_callout tick;
std::atomic<int> pairRequest{-1}, forgetRequest{-1}, reconnectRequest{-1};
std::atomic<int32_t> passkeyRequest{-1};
std::atomic<uint16_t> mac{invalid};
std::atomic<bool> encrypted{false};
std::atomic<uint8_t> subscriptions{0}, connectedMask{0};
std::atomic<uint32_t> generation{0};
std::atomic<int64_t> debugUntil{0};
std::atomic<bool> bleDiag{false};
int64_t nextHidSample = 0;
bool macIntervalRequested = false;
bool intervalRetry[3]{};
int64_t retryIntervalAt[3]{};

std::atomic<uint64_t> negotiated[3]{};
void recordTiming(uint8_t role, const ble_gap_conn_desc& desc) {
    negotiated[role] = uint64_t(desc.conn_itvl) | (uint64_t(desc.conn_latency) << 16) |
                       (uint64_t(desc.supervision_timeout) << 32);
}
void preferIntervals(uint8_t role, const ble_gap_conn_desc& desc) {
    const uint16_t min = role == 1 ? 6 : 9; // 7.5 ms mouse; 11.25 ms Mac.
    constexpr uint16_t max = 12;            // 15 ms
    if (desc.conn_itvl >= min && desc.conn_itvl <= max && !desc.conn_latency) return;
    ble_gap_upd_params request{};
    request.itvl_min = min;
    request.itvl_max = max;
    request.latency = 0;
    request.supervision_timeout = std::max<uint16_t>(desc.supervision_timeout, 100);
    if (const int rc = ble_gap_update_params(desc.conn_handle, &request)) {
        if ((rc == BLE_HS_EBUSY || rc == BLE_HS_EALREADY) && !intervalRetry[role]) {
            intervalRetry[role] = true;
            retryIntervalAt[role] = esp_timer_get_time() + 500000;
        }
        ESP_LOGW(tag, "%s interval request rc=%d", keys[role], rc);
    }
}
std::atomic<uint64_t> publicBindings[3]{};
ble_uuid16_t reportUuid = BLE_UUID16_INIT(0x2a4d);
uint16_t outputHandles[3]{};
portMUX_TYPE outputLock = portMUX_INITIALIZER_UNLOCKED;
uint8_t outputState[3][8]{};
constexpr uint8_t reportSizes[]{8, 5, 2};

int gap(ble_gap_event*, void*);
void nextReport(Peer&);
void fail(Peer& peer, const char* reason) {
    ESP_LOGW(tag, "HID setup handle=%u %s", peer.handle, reason);
    if (peer.handle != invalid) ble_gap_terminate(peer.handle, BLE_ERR_REM_USER_CONN_TERM);
}
bool equal(const ble_addr_t& a, const ble_addr_t& b) {
    return (a.type & 1) == (b.type & 1) && std::memcmp(a.val, b.val, 6) == 0;
}
void publishBinding(uint8_t role) {
    uint64_t value = bindings[role].valid ? (uint64_t(bindings[role].addr.type + 1) << 48) : 0;
    if (value)
        for (unsigned i = 0; i < 6; ++i) value |= uint64_t(bindings[role].addr.val[i]) << (8 * i);
    publicBindings[role] = value;
}
bool bind(uint8_t role, const ble_gap_conn_desc& desc) {
    auto addr = desc.peer_id_addr;
    addr.type &= 1;
    if (BLE_ADDR_IS_RPA(&addr)) return false;
    if (bindings[role].valid) return equal(bindings[role].addr, addr);
    if (!desc.sec_state.bonded || allowedRole != role) return false;
    for (uint8_t i = 0; i < 3; ++i)
        if (bindings[i].valid && equal(bindings[i].addr, addr)) return false;
    if (nvs_set_blob(store, keys[role], &addr, sizeof addr) != ESP_OK ||
        nvs_commit(store) != ESP_OK) return false;
    bindings[role] = {addr, true};
    publishBinding(role);
    allowedRole = -1;
    return true;
}
void removeUnexpectedBond(uint8_t role, uint16_t handle) {
    ble_gap_conn_desc desc{};
    if (ble_gap_conn_find(handle, &desc) || !desc.sec_state.bonded) return;
    for (const auto& binding : bindings)
        if (binding.valid && equal(binding.addr, desc.peer_id_addr)) return;
    ESP_LOGW(tag, "Discarding unassigned bond on role %u", role);
    ble_store_util_delete_peer(&desc.peer_id_addr);
}
void clearMacReports() {
    portENTER_CRITICAL(&outputLock);
    std::memset(outputState, 0, sizeof outputState);
    portEXIT_CRITICAL(&outputLock);
}
int access(uint16_t, uint16_t, ble_gatt_access_ctxt* c, void* arg) {
    const auto kind = reinterpret_cast<uintptr_t>(arg);
    const uint8_t info[]{0x11, 0x01, 0x00, 0x02}; // HID 1.11, normally connectable
    const uint8_t mode = 1;
    // Vendor source USB-IF, Espressif development VID and TinyUSB HID PID.
    const uint8_t pnp[]{0x02, 0x3a, 0x30, 0x04, 0x40, 0x00, 0x01};
    const uint8_t refs[][2]{{1,1},{2,1},{3,1}};
    uint8_t state[8]{};
    const void* data = nullptr;
    size_t size = 0;
    switch (kind) {
    case 0: data = info; size = sizeof info; break;
    case 1: data = reportMap; size = sizeof reportMap; break;
    case 2:
        if (c->op == BLE_GATT_ACCESS_OP_WRITE_CHR) {
            uint8_t requested{};
            return OS_MBUF_PKTLEN(c->om) == 1 && !os_mbuf_copydata(c->om, 0, 1, &requested) &&
                   requested == 1 ? 0 : BLE_ATT_ERR_VALUE_NOT_ALLOWED;
        }
        data = &mode; size = 1; break;
    case 3: return OS_MBUF_PKTLEN(c->om) == 1 ? 0 : BLE_ATT_ERR_INVALID_ATTR_VALUE_LEN;
    case 4: case 5: case 6:
        size = reportSizes[kind - 4];
        portENTER_CRITICAL(&outputLock);
        std::copy_n(outputState[kind - 4], size, state);
        portEXIT_CRITICAL(&outputLock);
        data = state;
        break;
    case 7: case 8: case 9: data = refs[kind - 7]; size = 2; break;
    case 10: data = pnp; size = sizeof pnp; break;
    }
    return os_mbuf_append(c->om, data, size) ? BLE_ATT_ERR_INSUFFICIENT_RES : 0;
}
ble_uuid16_t hid = BLE_UUID16_INIT(0x1812);
ble_uuid16_t info = BLE_UUID16_INIT(0x2a4a);
ble_uuid16_t map = BLE_UUID16_INIT(0x2a4b);
ble_uuid16_t mode = BLE_UUID16_INIT(0x2a4e);
ble_uuid16_t control = BLE_UUID16_INIT(0x2a4c);
ble_uuid16_t reference = BLE_UUID16_INIT(0x2908);
ble_uuid16_t deviceInfo = BLE_UUID16_INIT(0x180a);
ble_uuid16_t pnpId = BLE_UUID16_INIT(0x2a50);
ble_gatt_dsc_def descriptors[3][2]{};
ble_gatt_chr_def characteristics[8]{};
ble_gatt_chr_def infoCharacteristics[2]{};
ble_gatt_svc_def services[3]{};
void defineServices() {
    services[0].type = BLE_GATT_SVC_TYPE_PRIMARY;
    services[0].uuid = &hid.u;
    services[0].characteristics = characteristics;
    services[1].type = BLE_GATT_SVC_TYPE_PRIMARY;
    services[1].uuid = &deviceInfo.u;
    services[1].characteristics = infoCharacteristics;
    infoCharacteristics[0].uuid = &pnpId.u;
    infoCharacteristics[0].flags = BLE_GATT_CHR_F_READ;
    infoCharacteristics[0].access_cb = access;
    infoCharacteristics[0].arg = reinterpret_cast<void*>(uintptr_t(10));
    const ble_uuid16_t* uuids[]{&info, &map, &mode, &control, &reportUuid, &reportUuid, &reportUuid};
    for (unsigned i = 0; i < 7; ++i) {
        auto& c = characteristics[i];
        c.uuid = &uuids[i]->u;
        c.access_cb = access;
        c.arg = reinterpret_cast<void*>(uintptr_t(i));
        c.flags = BLE_GATT_CHR_F_READ | BLE_GATT_CHR_F_READ_ENC;
        if (i == 2) c.flags |= BLE_GATT_CHR_F_WRITE_NO_RSP | BLE_GATT_CHR_F_WRITE_ENC;
        if (i == 3) c.flags = BLE_GATT_CHR_F_WRITE_NO_RSP | BLE_GATT_CHR_F_WRITE_ENC;
        if (i < 4) continue;
        c.flags |= BLE_GATT_CHR_F_NOTIFY;
        c.val_handle = &outputHandles[i - 4];
        c.descriptors = descriptors[i - 4];
        auto& d = descriptors[i - 4][0];
        d.uuid = &reference.u;
        d.att_flags = BLE_ATT_F_READ | BLE_ATT_F_READ_ENC;
        d.access_cb = access;
        d.arg = reinterpret_cast<void*>(uintptr_t(i + 3));
    }
}

int subscribed(uint16_t conn, const ble_gatt_error* err, ble_gatt_attr*, void* arg) {
    auto& p = *static_cast<Peer*>(arg);
    if (p.handle != conn) return 0;
    if (err->status) { fail(p, "CCCD write"); return 0; }
    p.reports[p.index].input = true;
    ++p.index;
    nextReport(p);
    return 0;
}
int readReference(uint16_t conn, const ble_gatt_error* err, ble_gatt_attr* attr, void* arg) {
    auto& p = *static_cast<Peer*>(arg);
    if (p.handle != conn) return 0;
    uint8_t ref[2]{};
    auto& r = p.reports[p.index];
    if (!err->status && attr && OS_MBUF_PKTLEN(attr->om) == 2 &&
        !os_mbuf_copydata(attr->om, 0, 2, ref) && ref[1] == 1 && r.cccd) {
        r.id = ref[0];
        const uint8_t enable[]{1, 0};
        if (ble_gattc_write_flat(conn, r.cccd, enable, sizeof enable, subscribed, &p))
            fail(p, "CCCD initiation");
    } else {
        ++p.index;
        nextReport(p);
    }
    return 0;
}
int descriptorFound(uint16_t conn, const ble_gatt_error* err, uint16_t,
                    const ble_gatt_dsc* dsc, void* arg) {
    auto& p = *static_cast<Peer*>(arg);
    if (p.handle != conn) return 0;
    auto& r = p.reports[p.index];
    if (!err->status && dsc) {
        if (ble_uuid_u16(&dsc->uuid.u) == 0x2902) r.cccd = dsc->handle;
        if (ble_uuid_u16(&dsc->uuid.u) == 0x2908) r.reference = dsc->handle;
    } else if (err->status == BLE_HS_EDONE) {
        if (r.reference && r.cccd) {
            if (ble_gattc_read(conn, r.reference, readReference, &p)) fail(p, "Report Reference read");
        } else {
            ++p.index;
            nextReport(p);
        }
    } else fail(p, "descriptor discovery");
    return 0;
}
void nextReport(Peer& p) {
    while (p.index < p.reports.size() && p.reports[p.index].end <= p.reports[p.index].value)
        ++p.index;
    if (p.index == p.reports.size()) {
        if (std::none_of(p.reports.begin(), p.reports.end(), [](const auto& r) { return r.input; })) {
            fail(p, "no subscribable reports");
            return;
        }
        ble_gap_conn_desc desc{};
        const auto role = uint8_t(&p - peers);
        if (ble_gap_conn_find(p.handle, &desc) || !bind(role, desc)) {
            removeUnexpectedBond(role, p.handle);
            fail(p, "identity assignment failed");
            return;
        }
        recordTiming(role, desc);
        if (role == 1) preferIntervals(role, desc);
        p.working = true;
        connectedMask.fetch_or(1U << role);
        if (manualRole == role) manualRole = -1;
        ESP_LOGI(tag, "%s HID ready", keys[role]);
        return;
    }
    const auto& r = p.reports[p.index];
    if (ble_gattc_disc_all_dscs(p.handle, r.value, r.end, descriptorFound, &p))
        fail(p, "descriptor initiation");
}
int mapRead(uint16_t conn, const ble_gatt_error* err, ble_gatt_attr* a, void* arg) {
    auto& p = *static_cast<Peer*>(arg);
    if (p.handle != conn) return 0;
    if (!err->status && a) {
        const size_t length = OS_MBUF_PKTLEN(a->om);
        if (a->offset != p.mapBytes.size() || a->offset + length > 512) {
            fail(p, "invalid Report Map length");
            return 1;
        }
        p.mapBytes.resize(a->offset + length);
        if (length && os_mbuf_copydata(a->om, 0, length, p.mapBytes.data() + a->offset)) {
            fail(p, "Report Map copy");
            return 1;
        }
        return 0;
    }
    if (err->status != BLE_HS_EDONE || !p.parser.parse(p.mapBytes.data(), p.mapBytes.size())) {
        fail(p, "invalid Report Map");
        return 1;
    }
    const auto& bytes = p.mapBytes;
    const auto role = uint8_t(&p - peers);
    if (!(role == 0 ? p.parser.keyboard : p.parser.mouse)) {
        removeUnexpectedBond(role, conn);
        fail(p, "unexpected HID usage");
        return 0;
    }
    ESP_LOGI(tag, "%s Report Map length=%u", keys[role], unsigned(bytes.size()));
    if (hidLogsEnabled() && esp_timer_get_time() < debugUntil)
        ESP_LOGI("km-hid-in", "%s descriptor fields initialized, length=%u", keys[role], unsigned(bytes.size()));
    if (p.protocol) {
        const uint8_t reportMode = 1;
        const int rc = ble_gattc_write_no_rsp_flat(conn, p.protocol, &reportMode, 1);
        if (rc) ESP_LOGW(tag, "Report Protocol write failed: %d", rc);
    }
    nextReport(p);
    return 0;
}
int characteristicFound(uint16_t conn, const ble_gatt_error* err, const ble_gatt_chr* c, void* arg) {
    auto& p = *static_cast<Peer*>(arg);
    if (p.handle != conn) return 0;
    if (!err->status && c) {
        if (!p.reports.empty() && !p.reports.back().end) p.reports.back().end = c->def_handle - 1;
        auto uuid = ble_uuid_u16(&c->uuid.u);
        if (uuid == 0x2a4b) p.map = c->val_handle;
        if (uuid == 0x2a4e) p.protocol = c->val_handle;
        if (uuid == 0x2a4d && (c->properties & BLE_GATT_CHR_PROP_NOTIFY) && p.reports.size() < 32)
            p.reports.push_back({c->val_handle});
    } else if (err->status == BLE_HS_EDONE && p.map && !p.reports.empty()) {
        if (!p.reports.back().end) p.reports.back().end = p.serviceEnd;
        if (ble_gattc_read_long(conn, p.map, 0, mapRead, &p)) fail(p, "Report Map initiation");
    } else fail(p, "HID characteristics");
    return 0;
}
int serviceFound(uint16_t conn, const ble_gatt_error* err, const ble_gatt_svc* s, void* arg) {
    auto& p = *static_cast<Peer*>(arg);
    if (p.handle != conn) return 0;
    if (!err->status && s && !p.serviceEnd) {
        p.serviceEnd = s->end_handle;
        if (ble_gattc_disc_all_chrs(conn, s->start_handle, s->end_handle, characteristicFound, &p))
            fail(p, "characteristic initiation");
    } else if (err->status != BLE_HS_EDONE || !p.serviceEnd) fail(p, "HID service missing");
    return 0;
}
void scanReport(const ble_gap_disc_desc& d) {
    if (connecting >= 0 || (d.event_type != BLE_HCI_ADV_RPT_EVTYPE_ADV_IND &&
                            d.event_type != BLE_HCI_ADV_RPT_EVTYPE_DIR_IND &&
                            d.event_type != BLE_HCI_ADV_RPT_EVTYPE_SCAN_RSP)) return;
    ble_hs_adv_fields fields{};
    if (ble_hs_adv_parse_fields(&fields, d.data, d.length_data)) return;
    bool hasHid = false;
    for (unsigned i = 0; i < fields.num_uuids16; ++i) hasHid |= fields.uuids16[i].value == 0x1812;
    auto now = esp_timer_get_time();
    for (uint8_t role = 0; role < 2; ++role) {
        if (peers[role].handle != invalid || now < retryAt[role]) continue;
        if (bindings[role].valid) {
            if ((!settings.reconnect && manualRole != role) ||
                !equal(bindings[role].addr, d.addr)) continue;
        } else {
            if (allowedRole != role) continue;
            const auto* name = role == 0 ? settings.keyboardName : settings.mouseName;
            if (*name) {
                if (!fields.name || fields.name_len != std::strlen(name) ||
                    std::memcmp(name, fields.name, fields.name_len)) continue;
            } else if (!hasHid) continue;
        }
        if (ble_gap_disc_cancel()) return;
        connecting = role;
        if (ble_gap_connect(addressType, &d.addr, 5000, nullptr, gap, reinterpret_cast<void*>(uintptr_t(role + 1)))) {
            connecting = -1;
            retryAt[role] = now + 1500000;
        }
        return;
    }
}
void advertise() {
    if (mac != invalid || ble_gap_adv_active()) return;
    if (!(allowedRole == macRole ||
          (bindings[macRole].valid && (settings.reconnect || manualRole == macRole)))) return;
    ble_hs_adv_fields f{};
    f.flags = BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP;
    f.uuids16 = &hid;
    f.num_uuids16 = 1;
    f.uuids16_is_complete = true;
    f.appearance = 0x03c1;
    f.appearance_is_present = true;
    if (ble_gap_adv_set_fields(&f)) return;
    f = {};
    f.name = reinterpret_cast<const uint8_t*>(settings.bleName);
    f.name_len = std::min(size_t(29), std::strlen(settings.bleName));
    f.name_is_complete = f.name_len == std::strlen(settings.bleName);
    if (ble_gap_adv_rsp_set_fields(&f)) return;
    ble_gap_adv_params p{};
    p.conn_mode = BLE_GAP_CONN_MODE_UND;
    p.disc_mode = BLE_GAP_DISC_MODE_GEN;
    ble_gap_adv_start(addressType, nullptr, BLE_HS_FOREVER, &p, gap, nullptr);
}
int gap(ble_gap_event* e, void* arg) {
    const int role = int(reinterpret_cast<uintptr_t>(arg)) - 1;
    switch (e->type) {
    case BLE_GAP_EVENT_DISC: scanReport(e->disc); break;
    case BLE_GAP_EVENT_CONNECT: {
        const auto conn = e->connect.conn_handle;
        if (role >= 0) {
            connecting = -1;
            if (!e->connect.status) {
                peers[role] = {};
                peers[role].handle = conn;
                ble_gap_conn_desc d{};
                if (!ble_gap_conn_find(conn, &d)) recordTiming(role, d);
            } else retryAt[role] = esp_timer_get_time() + 1500000;
        } else if (!e->connect.status) {
            ble_gap_conn_desc d{};
            if (ble_gap_conn_find(conn, &d) ||
                (bindings[macRole].valid && !equal(bindings[macRole].addr, d.peer_id_addr)) ||
                (!bindings[macRole].valid && allowedRole != macRole)) {
                ble_gap_terminate(conn, BLE_ERR_REM_USER_CONN_TERM);
                break;
            }
            clearMacReports();
            mac = conn;
            recordTiming(macRole, d);
            ++generation;
            connectedMask.fetch_or(1U << macRole);
        }
        if (!e->connect.status) {
            auto rc = ble_gap_security_initiate(conn);
            if (rc && rc != BLE_HS_EALREADY) ble_gap_terminate(conn, BLE_ERR_REM_USER_CONN_TERM);
        }
        break;
    }
    case BLE_GAP_EVENT_ENC_CHANGE: {
        auto conn = e->enc_change.conn_handle;
        ble_gap_conn_desc d{};
        if (e->enc_change.status || ble_gap_conn_find(conn, &d) || !d.sec_state.encrypted) {
            ble_gap_terminate(conn, BLE_ERR_REM_USER_CONN_TERM);
            break;
        }
        if (role >= 0 && !peers[role].started) {
            peers[role].started = true;
            if (ble_gattc_disc_svc_by_uuid(conn, &hid.u, serviceFound, &peers[role]))
                fail(peers[role], "service initiation");
        } else if (role < 0 && mac == conn) {
            if (!bind(macRole, d)) {
                removeUnexpectedBond(macRole, conn);
                ble_gap_terminate(conn, BLE_ERR_REM_USER_CONN_TERM);
            } else {
                encrypted = true;
                macIntervalRequested = false;
                wakeRouter();
                if (manualRole == macRole) manualRole = -1;
            }
        }
        break;
    }
    case BLE_GAP_EVENT_DISCONNECT: {
        const auto id = uint8_t(role >= 0 ? role : macRole);
        retryIntervalAt[id] = 0;
        intervalRetry[id] = false;
        const auto conn = e->disconnect.conn.conn_handle;
        ESP_LOGI(tag, "Disconnected role=%d reason=%d", role, e->disconnect.reason);
        if (passkeyHandle == conn) passkeyHandle = -1;
        if (role >= 0) {
            negotiated[role] = 0;
            peers[role] = {};
            connectedMask.fetch_and(uint8_t(~(1U << role)));
            retryAt[role] = esp_timer_get_time() + 1000000;
            postInput({InputEvent::Lost, uint8_t(role), {}});
        } else if (mac == conn) {
            encrypted = false;
            subscriptions = 0;
            connectedMask.fetch_and(uint8_t(~(1U << macRole)));
            mac = invalid;
            negotiated[macRole] = 0;
            ++generation;
            wakeRouter();
            clearMacReports();
        }
        break;
    }
    case BLE_GAP_EVENT_CONN_UPDATE: {
        const auto conn = e->conn_update.conn_handle;
        const auto id = uint8_t(role >= 0 ? role : macRole);
        ble_gap_conn_desc d{};
        if ((role >= 0 ? peers[role].handle : mac.load()) == conn && !ble_gap_conn_find(conn, &d)) {
            recordTiming(id, d);
            if (bleDiag || e->conn_update.status)
                ESP_LOGI(tag, "%s interval units=%u latency=%u timeout units=%u rc=%d",
                     keys[id], d.conn_itvl, d.conn_latency, d.supervision_timeout, e->conn_update.status);
        }
        break;
    }
    case BLE_GAP_EVENT_SUBSCRIBE:
        if (e->subscribe.conn_handle == mac) {
            for (unsigned i = 0; i < 3; ++i) if (e->subscribe.attr_handle == outputHandles[i]) {
                if (e->subscribe.cur_notify) subscriptions.fetch_or(1U << i);
                else {
                    subscriptions.fetch_and(uint8_t(~(1U << i)));
                    ++generation;
                }
                wakeRouter();
            }
        }
        break;
    case BLE_GAP_EVENT_NOTIFY_RX: {
        const auto callbackStart = esp_timer_get_time();
        if (role >= 0 && peers[role].working) {
            auto& p = peers[role];
            uint8_t data[512];
            const auto count = OS_MBUF_PKTLEN(e->notify_rx.om);
            if (count > sizeof data || os_mbuf_copydata(e->notify_rx.om, 0, count, data)) break;
            for (auto& r : p.reports) {
                if (!r.input || r.value != e->notify_rx.attr_handle) continue;
                Input in;
                if (p.parser.decode(r.id, data, count, in)) {
                    const bool pointerOnly = in.mouse && !in.keyboard && !in.media && !in.vendor;

                    in.keyboard &= role == 0;
                    in.mouse &= role == 1;
                    in.media &= role == 0;
                    if (in.mouse) {
                        p.buttons = (p.buttons & ~in.buttonMask) | in.pointer.buttons;
                        in.pointer.buttons = p.buttons;
                    }
                    if (in.keyboard) {
                        r.keys = in.keys;
                        in.keys = {};
                        auto dest = in.keys.begin() + 2;
                        bool rollover = false;
                        for (const auto& state : p.reports) {
                            in.keys[0] |= state.keys[0];
                            for (auto it = state.keys.begin() + 2; it != state.keys.end(); ++it) {
                                if (!*it || std::find(in.keys.begin() + 2, dest, *it) != dest) continue;
                                if (*it < 4 || dest == in.keys.end()) { rollover = true; break; }
                                *dest++ = *it;
                            }
                        }
                        if (rollover) std::fill(in.keys.begin() + 2, in.keys.end(), 1);
                    }
                    if (in.media) {
                        r.usage = in.consumer;
                        if (!in.consumer)
                            for (const auto& state : p.reports)
                                if (state.usage) { in.consumer = state.usage; break; }
                    }
                    postInput({InputEvent::Report, uint8_t(role), in});
                    if (callbackStart >= nextHidSample && callbackStart < debugUntil && hidLogsEnabled()) {
                        nextHidSample = callbackStart + 1000000;
                        ESP_LOGI("km-hid-in", "HID metadata role=%d id=%u bytes=%u vendor=%d",
                                 role, r.id, count, in.vendor);
                        if (pointerOnly && in.mouse)
                            ESP_LOG_BUFFER_HEX_LEVEL("km-hid-in", data, std::min<int>(count, 16), ESP_LOG_INFO);
                    }
                    if (in.mouse) bleCallbackTiming(esp_timer_get_time() - callbackStart);
                }
                break;
            }
        }
        break;
    }
    case BLE_GAP_EVENT_PASSKEY_ACTION: {
        ble_sm_io io{};
        io.action = e->passkey.params.action;
        if (io.action == BLE_SM_IOACT_DISP) {
            io.passkey = esp_random() % 1000000;
            pairingNotice(io.passkey);
            ble_sm_inject_io(e->passkey.conn_handle, &io);
        } else if (io.action == BLE_SM_IOACT_INPUT) {
            passkeyHandle = e->passkey.conn_handle;
            pairingNotice(-1);
        }
        break;
    }
    case BLE_GAP_EVENT_REPEAT_PAIRING:
        return BLE_GAP_REPEAT_PAIRING_IGNORE;
    }
    return 0;
}
void maintenance(ble_npl_event*) {
    if (synced) {
        const auto now = esp_timer_get_time();
        if (bleReady() && !macIntervalRequested) {
            macIntervalRequested = true;
            ble_gap_conn_desc desc{};
            if (!ble_gap_conn_find(mac, &desc)) preferIntervals(macRole, desc);
        }
        for (uint8_t role : {uint8_t(1), macRole}) {
            if (!retryIntervalAt[role] || now < retryIntervalAt[role]) continue;
            retryIntervalAt[role] = 0;
            ble_gap_conn_desc desc{};
            if (!ble_gap_conn_find(role == macRole ? mac.load() : peers[1].handle, &desc))
                preferIntervals(role, desc);
        }
        int request = forgetRequest.exchange(-1);
        if (request >= 0) {
            if (allowedRole == request) allowedRole = -1;
            if (manualRole == request) manualRole = -1;
            auto handle = request < 2 ? peers[request].handle : mac.load();
            if (handle != invalid) ble_gap_terminate(handle, BLE_ERR_REM_USER_CONN_TERM);
            if (bindings[request].valid) {
                ble_store_util_delete_peer(&bindings[request].addr);
                nvs_erase_key(store, keys[request]);
                nvs_commit(store);
                bindings[request] = {};
                publishBinding(request);
            }
        }
        request = pairRequest.exchange(-1);
        if (request >= 0 && !bindings[request].valid) {
            allowedRole = request;
            pairUntil = now + 60000000;
        }
        if (now >= pairUntil) allowedRole = -1;
        request = reconnectRequest.exchange(-1);
        if (request >= 0 && bindings[request].valid) manualRole = request;
        const auto pass = passkeyRequest.exchange(-1);
        if (pass >= 0 && passkeyHandle >= 0) {
            ble_sm_io io{};
            io.action = BLE_SM_IOACT_INPUT;
            io.passkey = pass;
            ble_sm_inject_io(passkeyHandle, &io);
            passkeyHandle = -1;
        }
        if (allowedRole != macRole && !bindings[macRole].valid && ble_gap_adv_active()) ble_gap_adv_stop();
        advertise();
        bool wanted = false;
        for (uint8_t i = 0; i < 2; ++i)
            wanted |= peers[i].handle == invalid && now >= retryAt[i] &&
                      (allowedRole == i || (bindings[i].valid && (settings.reconnect || manualRole == i)));
        if (connecting < 0 && wanted && !ble_gap_disc_active()) {
            ble_gap_disc_params scan{};
            scan.itvl = 0x60;
            scan.window = 0x30;
            ble_gap_disc(addressType, 3000, &scan, gap, nullptr);
        }
        if (!wanted && ble_gap_disc_active()) ble_gap_disc_cancel();
    }
    ble_npl_callout_reset(&tick, ble_npl_time_ms_to_ticks32(250));
}
void reset(int reason) {
    synced = false;
    connecting = -1;
    encrypted = false;
    subscriptions = 0;
    mac = invalid;
    connectedMask = 0;
    for (auto& timing : negotiated) timing = 0;
    for (auto& retry : intervalRetry) retry = false;
    for (auto& when : retryIntervalAt) when = 0;
    macIntervalRequested = false;
    ++generation;
    clearMacReports();
    for (uint8_t i = 0; i < 2; ++i) {
        peers[i] = {};
        postInput({InputEvent::Lost, i, {}});
    }
    ESP_LOGW(tag, "Controller reset: %d", reason);
}
void sync() {
    synced = !ble_hs_id_infer_auto(0, &addressType);
    if (!synced) ESP_LOGE(tag, "BLE address unavailable");
}
void host(void*) { nimble_port_run(); nimble_port_freertos_deinit(); }
}

bool bleInit(const Config& c) {
    settings = c;
    if (nvs_open("km_bonds", NVS_READWRITE, &store) != ESP_OK || nimble_port_init() != ESP_OK) return false;
    for (uint8_t i = 0; i < 3; ++i) {
        size_t n = sizeof(ble_addr_t);
        bindings[i].valid = nvs_get_blob(store, keys[i], &bindings[i].addr, &n) == ESP_OK &&
                            n == sizeof(ble_addr_t) && bindings[i].addr.type <= 1;
        publishBinding(i);
    }
    ble_svc_gap_init();
    ble_svc_gatt_init();
    ble_svc_gap_device_name_set(c.bleName);
    ble_hs_cfg.sync_cb = sync;
    ble_hs_cfg.reset_cb = reset;
    ble_hs_cfg.sm_bonding = 1;
    ble_hs_cfg.sm_sc = 1;
    ble_hs_cfg.sm_io_cap = BLE_HS_IO_DISPLAY_ONLY;
    ble_hs_cfg.sm_our_key_dist = BLE_SM_PAIR_KEY_DIST_ENC | BLE_SM_PAIR_KEY_DIST_ID;
    ble_hs_cfg.sm_their_key_dist = BLE_SM_PAIR_KEY_DIST_ENC | BLE_SM_PAIR_KEY_DIST_ID;
    defineServices();
    if (ble_gatts_count_cfg(services) || ble_gatts_add_svcs(services)) return false;
    ble_store_config_init();
    ble_npl_callout_init(&tick, nimble_port_get_dflt_eventq(), maintenance, nullptr);
    ble_npl_callout_reset(&tick, ble_npl_time_ms_to_ticks32(250));
    nimble_port_freertos_init(host);
    return true;
}
bool bleReady() { return mac != invalid && encrypted && subscriptions == 7; }
uint32_t bleGeneration() { return generation; }
BleTiming bleTiming(uint8_t role) {
    auto value = negotiated[role].load();
    return {uint16_t(value), uint16_t(value >> 16), uint16_t(value >> 32)};
}
bool bleSend(Report id, const uint8_t* data, size_t count) {
    const auto epoch = generation.load();
    const auto handle = mac.load();
    if (!bleReady() || generation != epoch) return false;
    auto* om = ble_hs_mbuf_from_flat(data, count);
    if (!om) return false;
    if (ble_gatts_notify_custom(handle, outputHandles[id - 1], om) || generation != epoch) return false;
    portENTER_CRITICAL(&outputLock);
    std::copy_n(data, count, outputState[id - 1]);
    if (id == Mouse) std::fill_n(outputState[id - 1] + 1, 4, 0);
    portEXIT_CRITICAL(&outputLock);
    return true;
}
void blePair(uint8_t role) { if (role < 3) pairRequest = role; }
void bleForget(uint8_t role) { if (role < 3) forgetRequest = role; }
void bleReconnect(uint8_t role) { if (role < 3) reconnectRequest = role; }
void blePasskey(uint32_t passkey) { if (passkey <= 999999) passkeyRequest = passkey; }
bool bleConnected(uint8_t role) { return connectedMask & (1U << role); }
bool bleBound(uint8_t role) { return role < 3 && publicBindings[role] != 0; }
void bleDebug(int64_t until) { debugUntil = until; }
void setBleDiag(bool enabled) { bleDiag = enabled; }
void bleIdentity(uint8_t role, char (&out)[24]) {
    const auto v = role < 3 ? publicBindings[role].load() : 0;
    if (!v) { out[0] = 0; return; }
    std::snprintf(out, sizeof out, "%u/%02X:%02X:%02X:%02X:%02X:%02X",
                  unsigned((v >> 48) - 1), unsigned((v >> 40) & 255), unsigned((v >> 32) & 255),
                  unsigned((v >> 24) & 255), unsigned((v >> 16) & 255), unsigned((v >> 8) & 255),
                  unsigned(v & 255));
}
}
