import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { App, Form, Input, Modal, Popover, Switch } from "antd";
import { QuestionCircleOutlined } from "@ant-design/icons";

import { updateSettings, ApiError } from "@/api/client";
import { MONO } from "@/theme";
import { loadRealtimeEnabled, saveRealtimeEnabled } from "@/lib/userPrefs";

/**
 * SettingsModal —— 「配置设置」弹窗。
 * 两块配置:
 *  1. 前端 IP:测试运行不携带人员 IP 时的默认目标。
 *  2. Header 显示参数名:卡片快捷 Header 输入框 / 新增表单默认显示的那个 header(一般是 Token)。
 *
 * 说明文字不再平铺在表单里(显得啰嗦),统一收进每个 label 后面的问号图标里,
 * hover / 点击弹出(复用 ErrorRecordForm 的 Popover + QuestionCircleOutlined 模式)。
 */
interface SettingsModalProps {
  open: boolean;
  frontendIP: string;
  headerParamName: string;
  loginApi: string;
  tokenPath: string;
  tokenPrefix: string;
  onClose: () => void;
  onSaved: (frontendIP: string, headerParamName: string, loginApi: string, tokenPath: string, tokenPrefix: string) => void;
  /** 「实时更新(WebSocket 推送)」开关变化时回调,供 App 同步到 state */
  onRealtimeChange?: (enabled: boolean) => void;
}

/** label 文本 + 其后一个问号图标,点开看说明。 */
function LabelWithHelp({ label, help }: { label: string; help: ReactNode }) {
  return (
    <span>
      {label}
      <Popover content={<div style={{ maxWidth: 280, fontSize: 12, lineHeight: 1.7 }}>{help}</div>} trigger={["hover", "click"]}>
        <QuestionCircleOutlined style={{ marginLeft: 6, color: "#94A3B8", cursor: "help" }} />
      </Popover>
    </span>
  );
}

export default function SettingsModal({
  open,
  frontendIP,
  headerParamName,
  loginApi,
  tokenPath,
  tokenPrefix,
  onClose,
  onSaved,
  onRealtimeChange,
}: SettingsModalProps) {
  const { message } = App.useApp();
  const [ip, setIp] = useState(frontendIP);
  const [headerParam, setHeaderParam] = useState(headerParamName);
  const [login, setLogin] = useState(loginApi);
  const [tokenP, setTokenP] = useState(tokenPath);
  const [tokenPr, setTokenPr] = useState(tokenPrefix);
  const [realtime, setRealtime] = useState<boolean>(() => loadRealtimeEnabled());
  const [saving, setSaving] = useState(false);

  // 每次打开时把 prop 同步进本地 state(允许外部更新反映进来)。
  useEffect(() => {
    if (open) {
      setIp(frontendIP);
      setHeaderParam(headerParamName);
      setLogin(loginApi);
      setTokenP(tokenPath);
      setTokenPr(tokenPrefix);
      setRealtime(loadRealtimeEnabled());
    }
  }, [open, frontendIP, headerParamName, loginApi, tokenPath, tokenPrefix]);

  async function handleSave() {
    setSaving(true);
    try {
      const s = await updateSettings(ip.trim(), headerParam.trim(), login.trim(), tokenP.trim(), tokenPr, "");
      onSaved(s.frontend_ip, s.header_param_name, s.login_api, s.token_path, s.token_prefix);
      // 实时更新开关是纯前端本地偏好,直接落 localStorage
      saveRealtimeEnabled(realtime);
      onRealtimeChange?.(realtime);
      message.success("已保存");
      onClose();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="配置设置"
      open={open}
      onCancel={onClose}
      onOk={handleSave}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      okButtonProps={{ className: "btn-primary-gradient" }}
      destroyOnHidden
    >
      <Form layout="vertical" style={{ marginTop: 16 }}>
        <Form.Item
          label={
            <LabelWithHelp
              label="前端 IP(默认测试运行目标)"
              help="新增「接口报错」时若取消勾选「携带人员IP」,测试运行就会把请求发到这个 IP。留空时默认 http://localhost。"
            />
          }
        >
          <Input
            placeholder="如 192.168.1.10:5173 或 127.0.0.1:8080"
            value={ip}
            onChange={(e) => setIp(e.target.value)}
            style={{ fontFamily: MONO }}
          />
        </Form.Item>

        <Form.Item
          label={
            <LabelWithHelp
              label="默认 Header 参数名"
              help={
                <>
                  <div>
                    新增表单里默认显示这个 header 供编辑;卡片上也会出现一个快捷输入框可直接改它(一般是 Token,前缀可能不同)。
                  </div>
                  <div style={{ marginTop: 6, color: "#94A3B8" }}>
                    只影响默认显示哪个 header,其它 header 仍会被保存,只是新增表单里默认折叠不显示。
                  </div>
                </>
              }
            />
          }
        >
          <Input
            placeholder="如 Token / Authorization / X-Token"
            value={headerParam}
            onChange={(e) => setHeaderParam(e.target.value)}
            style={{ fontFamily: MONO }}
          />
        </Form.Item>

        <Form.Item
          label={
            <LabelWithHelp
              label="登录接口(自动刷新 Token)"
              help={
                <>
                  <div>
                    从 F12 控制台「Copy as fetch」复制登录请求粘进来即可(含地址、账号密码)。卡片 Token 行的 ⟳
                    按钮会调它拿新 Token 自动回填。
                  </div>
                  <div style={{ marginTop: 6, color: "#94A3B8" }}>
                    fetch 里自带的 IP / host 会被自动去掉,调用时换成卡片对应的 IP(指定了人员用人员 IP,否则用上面的前端 IP)。
                  </div>
                </>
              }
            />
          }
        >
          <Input.TextArea
            placeholder={`粘贴形如:\nfetch("http://10.0.0.1:8080/api/login", { "method":"POST", "body":"{\\"user\\":\\"a\\",\\"pwd\\":\\"b\\"}" })`}
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            autoSize={{ minRows: 3, maxRows: 8 }}
            style={{ fontFamily: MONO, fontSize: 12 }}
          />
        </Form.Item>

        <Form.Item
          label={
            <LabelWithHelp
              label="Token 字段路径"
              help={
                <>
                  <div>登录返回值里 token 所在的字段路径,用点号分层,如 data.token、result.access_token。</div>
                  <div style={{ marginTop: 6, color: "#94A3B8" }}>
                    留空则自动尝试常见路径(token / data.token / access_token …)。取不到会提示返回片段供你对照。
                  </div>
                </>
              }
            />
          }
        >
          <Input
            placeholder="如 data.token(留空自动猜)"
            value={tokenP}
            onChange={(e) => setTokenP(e.target.value)}
            style={{ fontFamily: MONO }}
          />
        </Form.Item>

        <Form.Item
          label={
            <LabelWithHelp
              label="Token 前缀"
              help={
                <>
                  <div>自动刷新 Token 后会自动拼接到 Token 值前面。例如填 "Bearer "，最终 Token 值为 "Bearer actual-token"。</div>
                  <div style={{ marginTop: 6, color: "#94A3B8" }}>
                    留空则不拼接前缀，直接使用接口返回的原始 Token 值。
                  </div>
                </>
              }
            />
          }
        >
          <Input
            placeholder="如 Bearer (留空不拼接)"
            value={tokenPr}
            onChange={(e) => setTokenPr(e.target.value)}
            style={{ fontFamily: MONO }}
          />
        </Form.Item>

        <Form.Item
          label={
            <LabelWithHelp
              label="实时更新(WebSocket 推送)"
              help={
                <>
                  <div>
                    开启:别人改卡片 / 发留言时,本地列表自动同步,卡片做一次「来消息」高亮。
                  </div>
                  <div style={{ marginTop: 6, color: "#94A3B8" }}>
                    关闭:不再自动接收推送,需要手动点右上「刷新」拉取最新数据。一般保持开启即可。
                  </div>
                </>
              }
            />
          }
        >
          <Switch checked={realtime} onChange={setRealtime} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
