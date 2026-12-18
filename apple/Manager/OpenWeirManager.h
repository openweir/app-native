#ifndef OPENWEIR_MANAGER_H
#define OPENWEIR_MANAGER_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef int32_t OpenWeirManagerResult;
enum {
  OPENWEIR_MANAGER_OK = 0,
  OPENWEIR_MANAGER_FAILED = 1,
  OPENWEIR_MANAGER_TIMED_OUT = 2,
  OPENWEIR_MANAGER_NOT_CONFIGURED = 3,
  OPENWEIR_MANAGER_NOT_CONNECTED = 4,
  OPENWEIR_MANAGER_NEEDS_APPROVAL = 5,
  OPENWEIR_MANAGER_NEEDS_REBOOT = 6,
  OPENWEIR_MANAGER_NOT_SIGNED_IN = 7,
  OPENWEIR_MANAGER_NOT_FOUND = 8,
  OPENWEIR_MANAGER_QUOTA_EXCEEDED = 9,
  OPENWEIR_MANAGER_UNREACHABLE = 10,
  OPENWEIR_MANAGER_BUSY = 11,
  OPENWEIR_MANAGER_CANCELLED = 12,
  OPENWEIR_MANAGER_TOO_LARGE = 13,
};

typedef int32_t OpenWeirTunnelStatus;
enum {
  OPENWEIR_TUNNEL_NOT_CONFIGURED = 0,
  OPENWEIR_TUNNEL_INVALID = 1,
  OPENWEIR_TUNNEL_DISCONNECTED = 2,
  OPENWEIR_TUNNEL_CONNECTING = 3,
  OPENWEIR_TUNNEL_CONNECTED = 4,
  OPENWEIR_TUNNEL_REASSERTING = 5,
  OPENWEIR_TUNNEL_DISCONNECTING = 6,
};

typedef int32_t OpenWeirICloudStatus;
enum {
  OPENWEIR_ICLOUD_UNSUPPORTED = 0,
  OPENWEIR_ICLOUD_AVAILABLE = 1,
  OPENWEIR_ICLOUD_NO_ACCOUNT = 2,
  OPENWEIR_ICLOUD_RESTRICTED = 3,
  OPENWEIR_ICLOUD_TEMPORARILY_UNAVAILABLE = 4,
  OPENWEIR_ICLOUD_COULD_NOT_DETERMINE = 5,
};

OpenWeirManagerResult openweir_manager_activate(double timeout_seconds, char **error);

OpenWeirManagerResult openweir_manager_deactivate(double timeout_seconds, char **error);

OpenWeirManagerResult openweir_manager_configure(bool include_all_networks, char **error);

OpenWeirManagerResult openweir_manager_start(double timeout_seconds, bool include_all_networks,
                                           char **error);

OpenWeirManagerResult openweir_manager_stop(double timeout_seconds, char **error);

OpenWeirManagerResult openweir_manager_status(OpenWeirTunnelStatus *status, char **error);

OpenWeirManagerResult openweir_manager_send(const uint8_t *request, size_t request_length,
                                          double timeout_seconds, uint8_t **response,
                                          size_t *response_length, char **error);

OpenWeirManagerResult openweir_manager_icloud_status(double timeout_seconds,
                                                   OpenWeirICloudStatus *status, char **error);

OpenWeirManagerResult openweir_manager_icloud_save(const char *name, const char *info,
                                                 const uint8_t *snapshot, size_t snapshot_length,
                                                 double timeout_seconds, char **error);

OpenWeirManagerResult openweir_manager_icloud_list(double timeout_seconds, char **list,
                                                 char **error);

OpenWeirManagerResult openweir_manager_icloud_download(const char *name, double timeout_seconds,
                                                     uint8_t **snapshot, size_t *snapshot_length,
                                                     char **error);

OpenWeirManagerResult openweir_manager_icloud_delete(const char *name, double timeout_seconds,
                                                   char **error);

void openweir_manager_free(void *pointer);

#ifdef __cplusplus
}
#endif

#endif
