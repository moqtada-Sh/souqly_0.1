# Souqly: video script (max 15 minutes, target 14:30)

Three speakers. The lines are in spoken Arabic; technical terms stay in English. Everything is shown live from the
repository; numbers we only read come from the evidence files open on screen. All writes go to the demo store (id 201)
and every script removes its own rows at the end.

Only Moqtada runs terminal commands. Batool and Masa use the website (and Grafana) and explain what they see.

| Order | Speaker | Content | Time | Clock |
|---|---|---|---|---|
| 1 | Batool | Site tour: Arabic first, then English | 3:00 | 0:00–3:00 |
| 2 | Moqtada | T01/T02, T04, T05, T06, T07, X1, X2, X3/X4 (live commands) | 8:30 | 3:00–11:30 |
| 3 | Masa | Merchant and admin dashboards, DB Insight HUD, Grafana and the alert (T09) | 3:00 | 11:30–14:30 |
| | | **Total** (30 s of margin) | **14:30** | |

Moqtada comes before Masa on purpose: the deadlock run in his T05 part fires the alert that Masa shows in Grafana.

Pace: about 110 spoken Arabic words per minute. Each block below is written to fit its time with a short pause for the
screen; if a run is slow, cut the line marked *(optional)*.

Never record between **00:15 and 01:00 UTC** (nightly backup; the T05 scripts refuse to start then).

---

## 1 · Batool · Site tour (3:00)

**Open on screen:** browser at `http://localhost:5173`, site in **Arabic** (RTL), DB Insight HUD visible in the corner.
Logged out. Demo shopper account ready (store `souqly-demo-store`).

| Time | On screen | Batool says |
|---|---|---|
| 0:00–0:25 | Home `/`, Arabic | "أهلاً، هاد Souqly. هو marketplace فيه 200 متجر، كل متجر إله زباينه ومنتجاته. ورا الموقع في database وحدة MySQL فيها تقريباً 68 مليون صف، وكل صفحة بتشوفوها بتقرا من الداتا الحقيقية." |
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

"كل ليلة الساعة 12:30 في backup كامل، وكل ربع ساعة بننسخ الـ binary logs. هاد آخر backup ومعلوماته. بالتجربة، حدا غلط وخلّى أسعار متجر كلها صفر. رجّعنا كل إشي ما عدا هاي الـ transaction بـ 21 دقيقة، وما ضاع ولا طلب. واكتشفنا إنه مع FULL row image، الطلبات اللي بعد الغلطة بتحمل السعر الغلط، فصلّحنا من الـ before-images."

### X1 · sharding (7:40–9:25)
**Open:** `/admin/shards` in the browser (the shard map, polling every 3 s) next to the terminal.
**Commands:** `npx tsx ../db/x1/drive.mts --seconds 90` (three shoppers checking out on store 201 without stopping) in one pane; in the other
`npx tsx ../db/x1/move-store.mts --store 201 --to 1`. **Then:** the driver's summary (503s during the freeze, first
order on shard 1), the store 201 tile on `/admin/shards` moving to shard 1, and the admin GMV report (both shards).

"هلأ عنا database تانية، shard 1، على port 3308. كل متجر بيعيش على shard واحد بس، وجدول الـ directory بيقول وين.
بهاد الـ pane في تلات زباين عم يعملوا checkout على متجر 201 بدون توقف، وبالـ pane التاني بنقل المتجر لـ shard 1 وهو شغال.
بالأول بينسخ الداتا والمتجر بيبيع عادي، بعدين بيوقف الكتابة كم ثانية (عنا حوالي 10 ثواني لأنه كل query بتمرق بالـ tunnel)، بيقارن checksums، وبيقلب الـ directory.
شوفوا: الـ checkouts اللي صارت وقت الـ freeze أخدت 503 مع Retry-After ورجعت نجحت، وما ضاع ولا طلب، والأرقام بدون فراغات.
وبالصفحة هاي، متجر 201 انتقل لـ shard 1. وتقرير الـ GMV صار يقرا من الاتنين ويجمع بالـ cents، والمجموع نفسه بالزبط."

**Measured on 28 Dec** (the numbers to expect on screen): 119 checkouts in 90 s, 0 lost or duplicated, 25 × 503
with Retry-After, write freeze 9.5 s, the first order after the flip with an id from 10¹².
<!-- evidence/x1/drive_2026-12-28T08-30-52_live.md, evidence/x1/move_201_2026-12-28T08-31-09.md -->

**Before recording:** store 201 already lives on shard 1 since 28 Dec. To show the move on camera, move it back to
shard 0 first (`--store 201 --to 0`, needs approval), or record the reverse move. Afterwards restore the demo with
`SHARDING_ENABLED=true npx tsx ../db/x1/demo-state.mts restore <snapshot>`.

### X2 · replica (9:25–10:30)
**Command:** `npx tsx ../db/x2/lag.mts` (40 checkouts + bursts on store 201, restored). **Then:** the admin report
response with `readFrom` (browser network panel), Grafana Replica row.

"عنا replica على نفس السيرفر، بتضل sync مع الـ primary بالـ GTID، فوق TLS. هلأ بنقيس الـ lag لكل transaction: تقريباً 4 milliseconds بالـ median. تقرير الأدمن بيقرا من الـ replica، بس بعد ما تأكد إنه عندها كل transaction موجودة بالـ primary. إذا كانت متأخرة، الـ primary بيجاوب. هيك التقرير عمره ما بيكون أقدم من الـ primary."

### X3/X4 · Elasticsearch and Kibana (10:30–11:30)
**Screen:** Kibana dashboards. **Commands:** `docker stop souqly-search-elasticsearch-1`, then reload
`/search?q=lamp` (response header `X-Search-Engine: mysql-fallback`), then `docker start souqly-search-elasticsearch-1`.

"بـ Kibana منشوف شو الناس بتدوّر، وطلبات آخر 90 يوم. هلأ رح أطفي Elasticsearch… والبحث لسا شغال: الـ API رجع لـ MySQL، والـ header بيحكي هيك. بالتجربة اللي عملناها، 226 بحث من 226 نجحوا وهو طافي. هلأ برجّعه، ومسا رح تكمّل."

---

## 3 · Masa · Dashboards, HUD and monitoring (3:00)

**Open on screen:** browser logged in as the **merchant of store 201** on `/merchant`; a second tab logged in as the
**platform admin** on `/admin`; DB Insight HUD visible; Grafana `http://localhost:3000` "Souqly Health" (last 15 min);
`ops/monitoring/data/alert-log/alerts.jsonl` open in the editor. No terminal.

| Time | On screen | Masa says |
|---|---|---|
| 11:30–12:15 | `/merchant` dashboard, then Orders: the order Batool made | "هاي لوحة التاجر: المبيعات، أكثر المنتجات مبيعاً، وطرق الدفع. والتاجر بيشوف متجره بس. حتى لو حاول يفتح منتج أو طلب من متجر ثاني، بيطلعله not found، وبينسجّل كمحاولة. وهاد الطلب اللي عملته بتول قبل شوي." |
| 12:15–12:45 | Point at the HUD while the dashboard loads | "هاد الـ DB Insight HUD: لكل request بيوريني قديش أخد السيرفر وقديش أخدت الـ database. تقريباً 100 millisecond من كل رقم هي المسافة للسيرفر." |
| 12:45–13:25 | `/admin`: GMV report, switch ILS → EUR | "هاي لوحة الأدمن: مبيعات كل يوم لكل المتاجر بنفس العملة. ما بنجمع عملات مختلفة مع بعض. وهاد التقرير بيقرا من الـ replica اللي حكى عنها مقتدى." |
| 13:25–14:15 | Grafana "Souqly Health": API, MySQL, server and backup panels; the Locks panel spike; then `alerts.jsonl`: **MySQLDeadlocks** firing and resolved | "هاد Grafana: حالة الـ API والـ MySQL والسيرفر والـ backups بشاشة وحدة. شايفين هاي القفزة؟ هاي الـ deadlocks اللي عملها مقتدى قبل شوي. وهون الـ alert: انبعت لما صارت الـ deadlocks، ورجع resolved لحاله لما وقفت." |
| 14:15–14:30 | Back to the home page | "وهيك بيكون Souqly. شكراً إلكم." |

---

## Checklist before recording

**Connections**
- [ ] SSH tunnel (from WSL; port 443 at the university):
  `ssh -p 443 -N -L 13306:127.0.0.1:3306 -L 19100:127.0.0.1:9100 -L 13307:127.0.0.1:3307 dbadmin@<server>`
  (after X1 also `-L 13308:127.0.0.1:3308`)
- [ ] A second SSH session on the server for T07 (`sudo ls`, `cat .info`)
- [ ] `npm run db:ping` (from `backend/`) answers
- [ ] Replica: Yes/Yes, lag 0 (Grafana Replica row green)

**Docker**
- [ ] Redis: `docker compose up -d` in `ops/`
- [ ] Monitoring: `docker compose up -d` in `ops/monitoring` (Prometheus 9090, Alertmanager 9093, Grafana 3000, both exporters, alert-log)
- [ ] Search: `docker compose up -d` in `ops/search` (Elasticsearch 9200, Kibana 5601); index count = MySQL products

**App**
- [ ] API: `npm run dev` in `backend/` (`SEARCH_ENGINE=es`, `DB_REPLICA_PORT=13307`, `SHARDING_ENABLED` as needed for X1)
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
- [ ] After recording: Batool's live order removed with restoreDemo, then the same check again
- [ ] No `.env`, password or token on screen; terminal history cleared of secrets
- [ ] Not between 00:15 and 01:00 UTC

**Rehearsal**
- [ ] One full run with a stopwatch; each speaker within ±10 s of their block, total ≤ 14:30
