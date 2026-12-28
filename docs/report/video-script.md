# Souqly: video script (max 15 minutes, target 14:30)

Three speakers. The lines are in spoken Arabic; technical terms stay in English. Everything is shown live from the
repository; numbers we only read come from the evidence files open on screen. All writes go to the demo store (id 201)
and every script removes its own rows at the end.

Only Moqtada runs terminal commands. Batool and Masa use the website (and Grafana) and explain what they see.

| Order | Speaker | Content | Time | Clock |
|---|---|---|---|---|
| 1 | Batool | Site tour: Arabic first, then English | 3:00 | 0:00–3:00 |
| 2 | Moqtada | T01/T02, T04, T05, T06, T07, X2, X3/X4, X1 (live commands) | 8:30 | 3:00–11:30 |
| 3 | Masa | Merchant and admin dashboards, DB Insight HUD, Grafana and the alert (T09) | 3:00 | 11:30–14:30 |
| | | **Total** (30 s of margin) | **14:30** | |

Moqtada comes before Masa on purpose: the deadlock run in his T05 part fires the alert that Masa shows in Grafana.
X1 is the last part of Moqtada's block on purpose: it moves store 201 to shard 1, and X2's lag script needs store 201
on shard 0 (the shard with the replica). Batool's order is made before the move and moves with the store, so Masa
still finds it.

Pace: about 110 spoken Arabic words per minute. Each block below is written to fit its time with a short pause for the
screen; if a run is slow, cut the line marked *(optional)*.

Never record between **00:15 and 01:00 UTC** (nightly backup; the T05 scripts refuse to start then).

---

## 1 · Batool · Site tour (3:00)

**Open on screen:** browser at `http://localhost:5173`, site in **Arabic** (RTL), DB Insight HUD visible in the corner.
Logged out. Demo shopper account ready (store `souqly-demo-store`).

| Time | On screen | Batool says |
|---|---|---|
| 0:00–0:25 | Home `/`, Arabic | "أهلاً، هاد Souqly. هو marketplace فيه 200 متجر، كل متجر إله زباينه ومنتجاته. ورا الموقع في database وحدة MySQL فيها تقريباً 72 مليون صف، وكل صفحة بتشوفوها بتقرا من الداتا الحقيقية." |
| 0:25–0:55 | Open a store, then a product | "هون متجر، وهاي صفحة منتج. لاحظوا السرعة: الصفحة بتفتح بأقل من ثانية، مع إنه الـ database على سيرفر بعيد." |
| 0:55–1:30 | Search box: `ygoa` | "هلأ بدي أبحث، وقصداً رح أغلط بالكتابة: ygoa بدل yoga. وبرضو طلعلي منتجات yoga. البحث شغال على Elasticsearch، فبيفهم الغلطات بالكتابة، والقديم ما كان يلاقي إشي." |
| 1:30–2:30 | Log in as the demo shopper, add two products to the cart, checkout, success page with the order number | "بعمل login كزبونة بمتجر الـ demo، بحط منتجين بالسلة، وبعمل checkout. هاد رقم الطلب: كل متجر إله تسلسل أرقام خاص فيه بدون فراغات. وكل هاد بينكتب بالـ database مرة وحدة: يا بينكتب كله، يا ولا إشي." |
| 2:30–3:00 | Language switch → **English**, the same page flips to left-to-right | "والموقع كله بيشتغل بالعربي والإنجليزي، والاتجاه بيتقلب لحاله. هلأ مقتدى رح يفرجيكم شو صاير ورا الكواليس." |

---

## 2 · Moqtada · The database, live (8:30)

**Open on screen:** terminal in `backend/` (large font); DBeaver with two sessions (A and B) on
`db/t05/deadlock-live.sql`, autocommit off, and a third `souqly_dba` session; editor tabs:
`evidence/t01/app_before_2026-12-18T14-24-00/top10.md`, `evidence/t02/load_compare.md`, `evidence/t07/pitr_2026-12-19.md`;
Kibana `http://localhost:5601`; browser tab `http://localhost:5173/search?q=lamp` with the network panel open.

### T01/T02 · slow queries and indexes (3:00–4:00)
**Screen:** `top10.md`, then `load_compare.md`. No command.

"بلّشنا بـ T01: شغّلنا الـ statements الحقيقية تبع الموقع ورتّبناها حسب الوقت. جدول events فيه 44 مليون صف وما إله غير primary key، وأخد 86 بالمية من الوقت. 'recently viewed' لحاله كان ياخد 17 ثانية ونص بالمعدّل.
بـ T02 زدنا index واحد بكل migration، وقسنا قبل وبعد. recently viewed نزل من 25 ثانية لـ 0.7 millisecond. ووقت الـ database بالـ load test كله نزل من 247 ثانية لـ 7.7 ثانية. وفي index شلناه لأنه أخد 600 MB وما حسّن إشي."

### T04 · the checkout transaction (4:00–4:55)
**Command:** `npm run demo:t04`

"هلأ الـ checkout لايف. أول إشي checkout عادي: صفوف بخمس جداول، والـ stock بينزل. بعدين دفع مرفوض بعد ما الطلب انكتب: rollback، صفر صفوف، والـ stock ما تغيّر. وآخر إشي نفس الـ idempotency key مرة ثانية: بيرجعلنا نفس الطلب الأول، وما بينكتب إشي مرتين. وبالآخر السكربت بيمسح كل اللي كتبه."

### T05 · race and deadlock (4:55–6:20)
**Command 1:** `npm run t05:race`

"خمسين زبون بدهم يشتروا 20 قطعة بنفس اللحظة. بالزبط 20 بينجحوا، و30 بيوصلهم sold out، والـ stock بيخلص على صفر، والأرقام بدون فراغات. الـ row lock هو اللي بيقرر، مش الحظ."

**DBeaver:** steps of `deadlock-live.sql`, part 1 (A locks DEMO-0001, B locks DEMO-0002, each asks for the other →
ERROR 1213), then part 2 (same order → B waits, no error). **Meanwhile in the terminal:** `npm run t05:deadlock`
(Masa shows the alert it fires).

"هلأ deadlock بإيدي. session A بتقفل منتج، وsession B بتقفل منتج ثاني، وبعدين كل وحدة بتطلب تبع الثانية. MySQL بيكتشف الدائرة وبيقتل وحدة منهم: error 1213. والحل عنا: دايماً نقفل بترتيب الـ id من الصغير للكبير. هيك B بتستنى بس، وما في deadlock. وإذا صار deadlock بالـ checkout، الـ app بيعيد المحاولة لحاله."

### T06 · partitions (6:20–6:55)
**DBeaver (`souqly_dba`):**
`EXPLAIN SELECT event_type, COUNT(*) FROM events WHERE occurred_at >= '2026-06-01' AND occurred_at < '2026-07-01' GROUP BY event_type;`
(EXPLAIN only, nothing is executed) → column `partitions` = `p2026_06`.

"جدول events مقسوم partitions حسب الشهر، 33 partition. لتقرير شهر واحد، MySQL بيقرا partition حزيران بس. قسناها: من 7.2 ثانية لـ 1.2. بس إذا الـ index أصلاً بيضيّق القراءة، الـ partitioning ما بيفرق، وهاد كمان وثّقناه."

### T07 · backup and PITR (6:55–7:40)
**Screen:** `evidence/t07/pitr_2026-12-19.md`. **Command** (SSH session on the server):
`sudo ls -lh /backup/dumps/ | tail -4` and `cat` of the newest `.info`

"كل ليلة الساعة 12:30 في backup كامل، وكل ربع ساعة بننسخ الـ binary logs. هاد آخر backup ومعلوماته. بالتجربة، حدا غلط وخلّى أسعار متجر كلها صفر. رجّعنا كل إشي ما عدا هاي الـ transaction بـ 21 دقيقة، والـ target تبعنا 30 دقيقة، وبهاي التجربة ما ضاع ولا طلب. واكتشفنا إنه مع FULL row image، الطلبات اللي بعد الغلطة بتحمل السعر الغلط، فصلّحنا من الـ before-images."

### X2 · replica (7:40–8:45)
**Command:** `npx tsx ../db/x2/lag.mts` (40 checkouts + bursts on store 201, restored). **Then:** the admin report
response with `readFrom` (browser network panel), Grafana Replica row.

"عنا replica على نفس السيرفر، بتضل sync مع الـ primary بالـ GTID، فوق TLS. هلأ بنقيس الـ lag لكل transaction: تقريباً 4 milliseconds بالـ median. تقرير الأدمن بيقرا من الـ replica، بس بعد ما تتأكد إنه عندها كل transaction كانت موجودة بالـ primary لحظة الطلب. إذا كانت متأخرة، الـ primary بيجاوب. وهاد replication مش high availability: ما في failover أوتوماتيكي."

### X3/X4 · Elasticsearch and Kibana (8:45–9:45)
**Screen:** Kibana dashboards. **Commands:** `docker stop souqly-search-elasticsearch-1`, then reload
`/search?q=lamp` (response header `X-Search-Engine: mysql-fallback`), then `docker start souqly-search-elasticsearch-1`.

"بـ Kibana منشوف شو الناس بتدوّر، وطلبات آخر 90 يوم. هلأ رح أطفي Elasticsearch… والبحث لسا شغال: الـ API رجع لـ MySQL، والـ header بيحكي هيك. بالتجربة اللي عملناها، 226 بحث من 226 نجحوا وهو طافي. هلأ برجّعه، وآخر إشي عندي: الـ sharding."

### X1 · sharding (9:45–11:30)
**Before this part:** store 201 is on shard 0 and `/admin/shards` shows it there (checklist).
**Open:** `/admin/shards` in the browser (the shard map, polling every 3 s) next to two terminal panes in `backend/`.
**Commands:** pane 1 `npx tsx ../db/x1/drive.mts --seconds 60` (three shoppers checking out on store 201 without
stopping); about 10 s later, pane 2 `npx tsx ../db/x1/move-store.mts --store 201 --to 1`. **Then:** the driver's
summary, the store 201 tile on `/admin/shards` moving to shard 1, and the admin GMV report (`readFrom`: both shards).

"هلأ عنا database تانية، shard 1، على port 3308. كل متجر بيعيش على shard واحد بس، وجدول الـ directory بيقول وين.
بهاد الـ pane في تلات زباين عم يعملوا checkout على متجر 201 بدون توقف، وبالـ pane التاني بنقل المتجر لـ shard 1 وهو شغال.
بالأول بينسخ الداتا والمتجر بيبيع عادي، بعدين بيوقف الكتابة كم ثانية (عنا حوالي 10 ثواني لأنه كل query بتمرق بالـ tunnel)، بيقارن checksums لكل جدول، وبيقلب الـ directory.
شوفوا: الـ checkouts اللي صارت وقت الـ freeze أخدت 503 مع Retry-After ورجعت نجحت، وما ضاع ولا طلب، والأرقام بدون فراغات. والطلبات الجديدة صار إلها IDs من 10 أس 12، يعني انكتبت على shard 1.
وبالصفحة هاي، متجر 201 انتقل لـ shard 1. وتقرير الـ GMV صار يقرا من الاتنين ويجمع بالـ cents، والمجموع نفسه بالزبط. هلأ مسا رح تكمّل."

**Measured on 28 Dec** (what to expect on screen; 90 s run then): 119 checkouts, 0 lost or duplicated, 25 × 503
with Retry-After, write freeze 9.5 s, the orders after the flip with ids from 10¹²; store 200 (EUR) was moved too
(freeze 6.2 s) and is on shard 1, so the EUR report already reads 32 of its orders from shard 1.
<!-- evidence/x1/drive_2026-12-28T08-30-52_live.md, evidence/x1/move_201_2026-12-28T08-31-09.md,
     evidence/x1/move_200_2026-12-28T08-34-51.md -->

---

## 3 · Masa · Dashboards, HUD and monitoring (3:00)

**Open on screen:** browser logged in as the **merchant of store 201** on `/merchant`; a second tab logged in as the
**platform admin** on `/admin`; DB Insight HUD visible; Grafana `http://localhost:3000` "Souqly Health" (last 15 min);
`ops/monitoring/data/alert-log/alerts.jsonl` open in the editor. No terminal.

| Time | On screen | Masa says |
|---|---|---|
| 11:30–12:15 | `/merchant` dashboard, then Orders: the order Batool made | "هاي لوحة التاجر: المبيعات، أكثر المنتجات مبيعاً، وطرق الدفع. والتاجر بيشوف متجره بس. حتى لو حاول يفتح منتج أو طلب من متجر ثاني، بيطلعله not found، وبينسجّل كمحاولة. وهاد الطلب اللي عملته بتول قبل شوي." |
| 12:15–12:45 | Point at the HUD while the dashboard loads | "هاد الـ DB Insight HUD: لكل request بيوريني قديش أخد السيرفر وقديش أخدت الـ database. تقريباً 100 millisecond من كل رقم هي المسافة للسيرفر." |
| 12:45–13:25 | `/admin`: GMV report, switch ILS → EUR | "هاي لوحة الأدمن: مبيعات كل يوم لكل المتاجر بنفس العملة. ما بنجمع عملات مختلفة مع بعض. وهاد التقرير بيقرا من الـ replica اللي حكى عنها مقتدى، ومن shard 1 للمتاجر اللي انتقلت: الـ API بيسأل الاتنين مع بعض وبيجمع." |
| 13:25–14:15 | Grafana "Souqly Health": API, MySQL, server and backup panels; the Locks panel spike; then `alerts.jsonl`: **MySQLDeadlocks** firing and resolved | "هاد Grafana: حالة الـ API والـ MySQL والسيرفر والـ backups بشاشة وحدة. شايفين هاي القفزة؟ هاي الـ deadlocks اللي عملها مقتدى قبل شوي. وهون الـ alert: انبعت لما صارت الـ deadlocks، ورجع resolved لحاله لما وقفت." |
| 14:15–14:30 | Back to the home page | "وهيك بيكون Souqly. شكراً إلكم." |

---

## Checklist before recording

**Connections**
- [ ] SSH tunnel (from WSL; port 443 at the university):
  `ssh -p 443 -N -L 13306:127.0.0.1:3306 -L 19100:127.0.0.1:9100 -L 13307:127.0.0.1:3307 dbadmin@<server>`
  plus `-L 13308:127.0.0.1:3308` (shard 1)
- [ ] A second SSH session on the server for T07 (`sudo ls`, `cat .info`)
- [ ] `npm run db:ping` (from `backend/`) answers
- [ ] Replica: Yes/Yes, lag 0 (Grafana Replica row green)

**Docker**
- [ ] Redis: `docker compose up -d` in `ops/`
- [ ] Monitoring: `docker compose up -d` in `ops/monitoring` (Prometheus 9090, Alertmanager 9093, Grafana 3000, the three exporters incl. shard 1, alert-log)
- [ ] Search: `docker compose up -d` in `ops/search` (Elasticsearch 9200, Kibana 5601); index count = MySQL products

**App**
- [ ] API: `npm run dev` in `backend/` (`SEARCH_ENGINE=es`, `DB_REPLICA_PORT=13307`, `SHARDING_ENABLED=true`)
- [ ] Frontend: `npm run dev` in `frontend/` → `http://localhost:5173`
- [ ] HUD visible; language switch works; the site starts in Arabic for Batool
- [ ] **Warm-up** (after every API start, before recording): open `/admin` and switch ILS → EUR → INR once, and open
      the merchant dashboard of store 201 once. The first admin report after a start takes ~2.5 s (replica pool
      connecting, replica buffer pool cold); warm it is under 1 s

**Accounts and tabs**
- [ ] Batool: logged out, demo shopper credentials at hand (not on screen)
- [ ] Masa: merchant of store 201 logged in on `/merchant`; admin logged in on `/admin` in a second tab
- [ ] Moqtada: editor tabs (T01 top10, T02 load_compare, T07 pitr), Kibana dashboards, browser network panel

**Tools**
- [ ] DBeaver: sessions A and B on `db/t05/deadlock-live.sql` (autocommit off), one `souqly_dba` session for EXPLAIN;
      password fields hidden
- [ ] Grafana "Souqly Health" open, time range last 15 minutes; `alerts.jsonl` open in the editor
- [ ] Kibana dashboards open (search analytics, orders 90 days)

**Data**
- [ ] Demo store clean before: `npx tsx ../db/x2/compare-demo.mts` (from `backend/`): assertGapFree passes,
      primary = replica, `S201-00000001` present
- [ ] Store 201 on shard 0, store 200 on shard 1 (`/admin/shards` as admin)
- [ ] Demo snapshot saved (from `backend/`): `SHARDING_ENABLED=true npx tsx ../db/x1/demo-state.mts save ../evidence/x1/live/snapshot_201_video.json`
- [ ] After recording: `SHARDING_ENABLED=true npx tsx ../db/x1/demo-state.mts restore ../evidence/x1/live/snapshot_201_video.json`
      (removes Batool's order and the driver's orders on the shard that now serves 201), then `demo-state.mts check`
- [ ] No `.env`, password or token on screen; terminal history cleared of secrets
- [ ] Not between 00:15 and 01:00 UTC

**Rehearsal**
- [ ] One full run with a stopwatch; each speaker within ±10 s of their block, total ≤ 14:30

**Repeating the live move (another take, or if the examiner asks for it live)**

Store 201 has to go back to shard 0 first. On shard 0, `souqly_mover` normally writes only the fence and the
directory (it can never write a real store's rows there), so the way back needs a short grant:
1. Restore the demo on shard 1 first (above). The move to shard 0 is refused while the store has orders with ids
   ≥ 10¹² (they would push shard 0's AUTO_INCREMENT into shard 1's range). For the same reason this direction runs
   with **no** checkout driver.
2. On the server: `sudo mysql < ops/shard1/shard0-mover-moveback.sql` (INSERT/UPDATE/DELETE on the 9 store tables).
3. From `backend/`: `npx tsx ../db/x1/move-store.mts --store 201 --to 0 --dry-run`, then without `--dry-run`.
   The delta removes on shard 0 whatever the store no longer has (the demo orders of the last take).
4. On the server: `sudo mysql < ops/shard1/shard0-mover-revoke.sql`; `SHOW GRANTS` must list only SELECT on
   `shopdb_full.*`, INSERT/UPDATE on `store_shard_state`, UPDATE on `shard_map`.
5. Checks: `/admin/shards` (201 on shard 0), `npx tsx ../db/x2/compare-demo.mts` (primary = replica, gap-free),
   `SHARDING_ENABLED=true npx tsx ../db/x1/demo-state.mts check`.

`move-store --rollback` now refuses a move back to shard 0 (or any target that held an earlier copy) and writes
nothing; a stopped move back is unfrozen by hand (`ops/shard1/shard0-fence-201-moved.sql` and the source fence/directory
back to active). Local test: `evidence/x1/rollback_guard_local_2026-12-28T11-03-03.md` (28/28).
<!-- evidence/x1/move_back_201_stopped_2026-12-28.md, evidence/x1/move_201_2026-12-28T10-00-48.md -->
