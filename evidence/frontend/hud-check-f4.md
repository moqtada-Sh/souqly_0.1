# HUD vs backend log, 3 sample requests (F4 acceptance)

Run 2026-12-19T01:56:22.110Z · admin pages with the HUD on · HUD values read from the panel; log values from the
backend's pino line for the same request id (`requestId`, `ms`, `dbMs`).

| request | request id | HUD db | HUD app | HUD total | log dbMs | log ms | log − HUD total |
|---|---|---|---|---|---|---|---|
| `/admin/reports/daily` | `9b7f6bbc-e1e3-4ee5-b128-95530076645d` | 684 | 2 | 686 | 683.8 | 686.1 | 0.1 |
| `/admin/tenants` | `233ff5d6-b115-4dad-8a9a-55e91e5dffa5` | 114 | 1.4 | 115 | 113.8 | 115.7 | 0.7 |
| `/admin/stores` | `2dd7c783-1892-4fe5-b7ea-6fd46852a122` | 100 | 2.4 | 103 | 100.3 | 103.1 | 0.1 |

- db is the same per-request clock in `Server-Timing` and in the log line: equal up to the HUD rounding (whole ms from 10 ms up).
- app = total − db in the header. The log's `ms` is taken on `finish` (after the body is sent), the header's
  total when the head is written, so the log is a fraction of a millisecond to a few ms later.
- Screenshot of the HUD: screenshots/f4/hud/stores-en-light-desktop.png.
