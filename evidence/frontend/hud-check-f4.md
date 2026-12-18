# HUD vs backend log, 3 sample requests (F4 acceptance)

Run 2026-12-18T22:20:16.332Z · admin pages with the HUD on · HUD values read from the panel; log values from the
backend's pino line for the same request id (`requestId`, `ms`, `dbMs`).

| request | request id | HUD db | HUD app | HUD total | log dbMs | log ms | log − HUD total |
|---|---|---|---|---|---|---|---|
| `/admin/reports/daily` | `87406917-5207-490b-bc75-18e5753db661` | 626 | 1.6 | 628 | 626.2 | 628.1 | 0.1 |
| `/admin/tenants` | `118e0c81-9ef5-42c0-b4d0-8eff4f0dfecb` | 103 | 1.5 | 105 | 102.9 | 104.9 | -0.1 |
| `/admin/stores` | `9d37196d-e0de-45cc-8029-58ca99437f76` | 100 | 1.3 | 102 | 100.4 | 101.9 | -0.1 |

- db is the same per-request clock in `Server-Timing` and in the log line: equal up to the HUD rounding (whole ms from 10 ms up).
- app = total − db in the header. The log's `ms` is taken on `finish` (after the body is sent), the header's
  total when the head is written, so the log is a fraction of a millisecond to a few ms later.
- Screenshot of the HUD: screenshots/f4/hud/stores-en-light-desktop.png.
