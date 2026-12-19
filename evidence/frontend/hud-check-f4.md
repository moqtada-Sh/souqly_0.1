# HUD vs backend log, 3 sample requests (F4 acceptance)

Run 2026-12-19T12:00:25.805Z · admin pages with the HUD on · HUD values read from the panel; log values from the
backend's pino line for the same request id (`requestId`, `ms`, `dbMs`).

| request | request id | HUD db | HUD app | HUD total | log dbMs | log ms | log − HUD total |
|---|---|---|---|---|---|---|---|
| `/admin/reports/daily` | `b2c4c695-f569-4717-b7b5-78bcf75b3d83` | 625 | 4.2 | 629 | 625.2 | 630.9 | 1.9 |
| `/admin/tenants` | `ad3f7ac6-c2fb-4645-a71d-b51bd35a21dc` | 109 | 2.3 | 111 | 108.6 | 113.1 | 2.1 |
| `/admin/stores` | `7edf303d-2adb-4ef6-a06d-a4399b6096e9` | 105 | 2.5 | 107 | 104.8 | 109 | 2.0 |

- db is the same per-request clock in `Server-Timing` and in the log line: equal up to the HUD rounding (whole ms from 10 ms up).
- app = total − db in the header. The log's `ms` is taken on `finish` (after the body is sent), the header's
  total when the head is written, so the log is a fraction of a millisecond to a few ms later.
- Screenshot of the HUD: screenshots/f4/hud/stores-en-light-desktop.png.
