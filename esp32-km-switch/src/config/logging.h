#pragma once
#include <cstdint>
namespace km {
void initLogging();
bool logCommand(const char* args);
void drainLogs();
void pairingNotice(int32_t passkey);
void drainPairingNotices();
bool hidLogsEnabled();
}
