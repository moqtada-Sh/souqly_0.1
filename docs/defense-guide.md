# دليل الدفاع: Souqly (DB102)

لكل موضوع: المشكلة، الحل، ليش مش البدائل، الأرقام، الحدود، و 3 أسئلة صعبة مع جوابها. كل رقم هون موجود بالتقرير
ومصدره بـ `docs/evidence-index.md`. القاعدة بالدفاع: إذا ما في رقم مثبت، منحكي "ما قسناه".

---

## الداتا نفسها (سؤال أكيد بيجي)

- **الرقم:** 71.9 مليون صف بالاستيراد الأصلي. مضبوط بـ `COUNT(*)` بتاريخ 19 Dec، على نسخة الـ PITR المسترجعة:
  - orders 6,000,007؛
  - order_items 14,395,930؛
  - payments 5,975,947؛
  - events 43,999,992.
- **ليش النسخة الأولى من التقرير قالت 68M؟** الرقم إجا من ملاحظات المشروع الأولى، وما في ملف بيوثّق كيف انحسب.
  أرقام الجداول اللي جنبه أقل من الـ count المضبوط، متل تقديرات `information_schema.table_rows` بـ InnoDB (عيّنات
  من الـ pages). صحّحناه بالـ audit النهائي.
- **مش محسوب:**
  - `events_old`: نسخة 44M الأصلية بعد T06، محفوظة لبعد التسليم؛
  - نسخ المتجرين 200 و 201 على الـ shard التاني، محمية بالـ fence.

**س: ليش ما عملتوا `COUNT(*)` اليوم؟**
ج: لأنه count على الـ replica سبّب OOM بالـ cgroup تبعها (28 Dec). أرقام 19 Dec مضبوطة ومثبتة بملف. ما بنعيد
scan تقيل قبل التسليم.

---

## T01: إيجاد الـ queries البطيئة

- **المشكلة:** لازم نعرف شو الأغلى قبل ما نغيّر إشي.
- **الحل:**
  - شغّلنا الـ mix الحقيقي تبع الـ app (`db/t01/queries.js`) كـ load test؛
  - رتّبنا حسب الوقت الكلي من `performance_schema` digests؛
  - قرأنا `EXPLAIN ANALYZE` للعشرة الأسوأ بست أسئلة.
- **ليش مش البدائل:**
  - الـ slow log لحاله بيعطي statements بس، بدون تجميع digest بالوقت الكلي؛
  - `EXPLAIN` بدون ANALYZE بيعطي تقديرات، وإحنا لقينا تقدير 59,386 مقابل 6 فعلي.
- **الأرقام:**
  - `events` أخد 86% من الوقت المقاس؛
  - recently viewed كان average 17.6 s، و 176M صف examined مقابل 37 sent.
- **الحدود:**
  - القياس عبر tunnel (~100 ms round trip)؛
  - load test بـ 20 جولة و 4 workers، مش traffic حقيقي.

**س1: كيف بتعرف إنه الـ workload بيمثّل الواقع؟**
ج: هو نفس الـ statements اللي الـ app بيبعتها حرفياً (test بيتأكد إنه `queries.js` مطابق للـ app، `t01-parity.test.ts`)،
بنسب الصفحات اللي حددناها. هو تقريب لـ traffic حقيقي مش نسخة منه، والترتيب كان واضح جداً (86% لجدول واحد).

**س2: ليش total time مش average؟**
ج: لأنه الـ query اللي بتنعمل كتير وسريعة ممكن تكلّف أكتر من وحدة بطيئة نادرة. الـ total بيقول وين بيروح وقت الـ
server فعلاً.

**س3: الـ digests بتتأثر بالـ cache؟**
ج: آه، فعملنا TRUNCATE للـ digests قبل الجولة، وبالـ T02 قسنا warm median و cold منفصلين.

---

## T02: Indexes قبل وبعد

- **الحل:**
  - index واحد بكل migration، وقبل وبعد على نفس الـ statements ونفس الـ arguments؛
  - مع write cost والحجم.
- **الأرقام:**
  - recently viewed من 25,384.7 ms لـ 0.7 ms (44,000,002 لـ 53 صف)؛
  - وقت الـ DB الكلي بالـ load test من 246.8 s لـ 7.7 s؛
  - insert order من 0.475 لـ 0.486 ms.
- **ليش مش البدائل:**
  - **covering index على `order_items`:** جرّبناه وما حسّن إشي (+597 MB)، فرجّعناه. بالأول قرأنا النتيجة غلط لأنه
    الـ optimizer غيّر خطته بعد `ANALYZE TABLE`، وصحّحنا القراءة من الخطط المحفوظة.
  - **FULLTEXT:** أجّلناه لـ X3 لأنه بيغيّر معنى البحث (كلمات كاملة).
- **الحدود:**
  - indexes الـ events بتكبّر الكتابة على جدول 44M؛
  - "top products" بالـ dashboard لسا أبطأ جزء (ما بنينا summary table).

**س1: ليش `(store_id, created_at)` مش redundant مع `(store_id, created_at, status, total)`؟**
ج: InnoDB بيضيف الـ PK لكل secondary index. الـ index القصير بيعطي ترتيب `(created_at, id)` اللي بيحتاجه الـ
keyset pagination. بدونه store 1 قرأ 719,360 صف مع filesort.

**س2: الـ indexes الجديدة ما بتبطّئ الـ checkout؟**
ج: قسنا: insert order من 0.475 لـ 0.486 ms. والـ checkout p95 كان 539 ms، معظمه round trips عبر الـ tunnel.

**س3: ليش median warm؟ مش بيخبّي الـ cold؟**
ج: سجلنا الاتنين. الـ cold بالـ T06 مثلاً: 25.7 s لـ 1.72 s. الـ warm بيقيس الخطة، والـ cold بيقيس الـ IO.

---

## T04: الـ checkout transaction

- **المشكلة:** 5 جداول (order, items, payment, event, idempotency key)، وتنزيل stock، ورقم طلب بدون فراغات. يا كل
  إشي يا ولا إشي، والطلب المكرر ما يعمل طلب تاني.
- **الحل:**
  - transaction وحدة بـ READ COMMITTED؛
  - `FOR UPDATE` على المنتجات بترتيب id تصاعدي؛
  - صف sequence لكل متجر؛
  - idempotency key لكل طلب؛
  - retry على 1213 (deadlock) و 1205 (lock wait timeout).
- **ليش مش البدائل:**
  - **AUTO_INCREMENT لرقم الطلب:** بيعمل فراغات بعد rollback.
  - **Optimistic locking (version):** مع 50 مشتري على نفس الصف كان رح يعمل retries كتير.
  - **SERIALIZABLE:** جرّبناه بـ T05 وطلع deadlock storm.
- **الأرقام (demo على 201):**
  - commit → `S201-00000001`؛
  - دفع مرفوض → 402 و ROLLBACK، صفر صفوف جديدة؛
  - نفس الـ key → نفس الطلب (`replayed=true`).
- **الحدود:** 5 round trips لكل checkout عبر الـ tunnel (p50 517 ms).

**س1: نفس الـ idempotency key مع payload مختلف؟**
ج: منخزّن `request_hash` (sha256 لعنوان الشحن وطريقة الدفع). إذا الـ key نفسه والـ hash مختلف، أو user تاني، بيرجع
422 `IDEMPOTENCY_KEY_REUSED`، وما بيرجّع الطلب القديم. الـ cart مش جزء من الـ hash عن قصد، لأنه الـ key بيسمّي محاولة
checkout وحدة. في test لهالحالة ونجح (`evidence/final/final_checks_2026-12-28.md`).

**س2: طلبين بنفس اللحظة بنفس الـ key؟**
ج: الـ PK على `(store_id, idem_key)` بيضمن إنه واحد بس بيعمل commit، والتاني بيرجّع نفس الطلب كـ replay. في test
"double click": طلبين متزامنين، طلب واحد (201 و 200 replay)، والـ stock نزل مرة وحدة بس. نجح.

**س3: كيف الرقم بضل gap-free إذا الدفع فشل بعد ما أخدنا الرقم؟**
ج: الرقم بيتاخد من `store_order_seq` جوا نفس الـ transaction. الـ ROLLBACK بيرجّع الـ sequence كمان، فالرقم ما
بيضيع. `assertGapFree` بيفحص هالإشي بكل script.

---

## T05: Concurrency

- **الأرقام:**
  - **race:** 50 مشتري على 20 قطعة. 20 نجحوا، 30 أخدوا 409، والـ stock صفر. PASS × 3.
  - **deadlock:** بالترتيب المعاكس 20/20 deadlocks، وبالترتيب التصاعدي 0.
  - **isolation:**
    - الـ checkout الحقيقي صح بـ RC و RR؛
    - read-modify-write الساذج باع 50 من 20 بالمستويين؛
    - SERIALIZABLE: 271 deadlock، 11 بيع، 39 استسلموا.
- **ليش مش SERIALIZABLE؟** متسق، بس كل read بياخد shared lock، فالـ upgrade لـ exclusive بيعمل deadlocks كتير.
  الـ `FOR UPDATE` الصريح بيعطي نفس الصحة بدون العاصفة.
- **الحدود:** الـ tunnel بيطوّل الـ locks، فالـ timings أعلى من الواقع. بس النتيجة (العدد) بيقررها الـ lock، مش الوقت.

**س1: ليش RR ما منع الـ lost update بالـ RMW الساذج؟**
ج: بـ InnoDB الـ consistent read ما بياخد lock، فالـ transactions التنتين قرأوا نفس القيمة. RR بيحمي القراءة المتكررة
جوا الـ transaction، مش الكتابة بناءً على قراءة قديمة. الحل `FOR UPDATE` أو `UPDATE ... SET stock = stock - 1 WHERE stock >= 1`.

**س2: الـ retry ما ممكن يعمل طلب مكرر؟**
ج: الـ retry بيعيد الـ transaction كلها، والأولى عملت rollback كامل. والـ idempotency key بيمنع التكرار بين requests.

**س3: كيف بتعرف إنه الـ deadlock حقيقي مش محاكاة؟**
ج: InnoDB رجّع 1213، والـ alert `MySQLDeadlocks` بـ T09 اشتغل من نفس الـ script (15:42:23).

---

## T06: Partitioning لـ `events`

- **الحل:**
  - نسخة مقسّمة شهرياً (33 partition)؛
  - نسخنا 43,999,992 صف بـ 367 s على chunks قابلة للاستئناف؛
  - تحقق لكل شهر: count و sum of ids و checksum، 26/26 متساوي؛
  - swap بـ write lock تقريباً 0.85 s.
- **الأرقام:**
  - تقرير شهر من 7.24 s لـ 1.18 s warm (25.7 لـ 1.72 cold)، partition وحدة من 33؛
  - funnel لمتجر من 45.5 لـ 42.0 ms؛
  - recently viewed من 0.75 لـ 1.84 ms (لازم يقرا الـ 33).
- **ليش مش البدائل:** الـ index وحده ما بيساعد query ما فيها `store_id`. والـ partitioning كمان بيسهّل حذف/أرشفة
  شهر كامل.
- **الحدود:**
  - الـ PK صار `(id, occurred_at)` لأنه MySQL بيطلب الـ partition key بكل unique key؛
  - ما في FK على `events`؛
  - query بدون تاريخ بيقرا كل الـ partitions.

**س1: ليش recently viewed صار أبطأ؟**
ج: ما فيه شرط تاريخ، فـ partition pruning ما بيشتغل، وبيفتح 33 partition بدل B-tree واحد. 1.84 ms لسا ضمن الهدف،
وقلناها بالتقرير.

**س2: كيف عملتوا الـ swap بدون downtime؟**
ج: `RENAME TABLE` ذري للجدولين تحت write lock حوالي 0.85 s، بعد ما الـ indexes انضافت online.

**س3: ليش ما في FK على الـ partitioned table؟**
ج: MySQL ما بيدعم FK على partitioned InnoDB tables. والـ events أصلاً بدون FK بالداتا الأصلية (dashed بالـ ERD).

---

## T07: Backup و PITR

- **الحل:**
  - `mysqldump` كل ليلة (00:30 UTC) مع الـ binlog position؛
  - نسخ الـ binlogs كل 15 دقيقة لـ `/backup`؛
  - checksums، و retention 7 أيام؛
  - نسخة off-site على اللابتوب (200 ملف، 6.72 GiB، 0 أخطاء).
- **الأهداف:**
  - **RPO ≤ 15 دقيقة:** هاد اللي بيضيع إذا السيرفر راح قبل نسخ آخر binlog.
  - **RTO ≤ 30 دقيقة:** المقاس 1288 s = 21.5 دقيقة (restore 1285 + replay 3).
- **الدريل:**
  - 3 checkouts، بعدين الغلطة (`UPDATE products SET price = 0` لمتجر 201)، بعدين 3 checkouts كمان؛
  - رجّعنا كل إشي ما عدا الـ transaction الغلط؛
  - الـ 7 طلبات موجودة: S201-00000001 (الأصلي) و 3 قبل و 3 بعد؛
  - بس 3 أسعار من 12 ضلّت صفر.
- **الاكتشاف:** مع `binlog_row_image = FULL`، تحديث الـ stock بعد الغلطة بيسجّل الصف كامل، والصف فيه السعر 0.
  صلّحنا من الـ before-images تبع الـ transaction الغلط: 12 صف، بالزبط snapshot قبل الغلطة بـ 6 ثواني.
- **الحدود:**
  - **"ما ضاع إشي":** من دريل واحد، على 12 صف بمتجر demo. مش ضمان.
  - **الـ off-site:** على اللابتوب، مش مكان مستقل.
  - **وقت الـ restore:** الـ dump المنطقي بطيء (~21 دقيقة)؛ backup فيزيائي (XtraBackup/CLONE) كان رح يكون أسرع.

**س1: ليش RPO 15 دقيقة مش صفر؟**
ج: الـ binlog بينسخ كل 15 دقيقة. RPO صفر بدها نسخ متزامن لمكان تاني (semi-sync replica على host تاني)، وما عنا host
تاني. الـ replica على نفس الجهاز ما بتحمي من فقدان الجهاز.

**س2: ليش ما استعملتوا MINIMAL row image؟**
ج: MINIMAL كان رح يحل مشكلة الدريل، بس بيخسّرنا الـ before-image الكامل اللي صلّحنا منه. وبيصعّب التحقيق بعد
الحادثة. اخترنا FULL، وطريقة الإصلاح من الـ before-images موثّقة.

**س3: كيف بتعرف إنه الـ restore بيشتغل؟**
ج: عملناه فعلاً لقاعدة scratch، وتحققنا بالـ counts المضبوطة لكل جدول مقابل الإنتاج لنفس الـ max id. الدريل
بيفشل إذا أي جدول اختلف.

---

## T09: Monitoring و alerts

- **الحل:**
  - Prometheus، Alertmanager، Grafana؛
  - mysqld_exporter و node_exporter (loopback عبر الـ tunnel)، و API metrics، و backup metrics؛
  - الـ rules مفحوصة بـ `promtool`.
- **الأرقام:**
  - deadlocks: firing 15:42:23، resolved 15:44:11؛
  - MySQLDown: 15:52:23 لـ 15:59:17؛
  - ShardDown (X1): fired بعد 84 s، و resolved بعد 24 s.
- **الاكتشاف:** لما Docker على اللابتوب وقف، الـ API والـ Prometheus وقفوا مع بعض، وما اشتغل ولا alert. ضفنا
  watchdog alert و runbook.
- **الحدود:** الـ monitoring على اللابتوب، فما بيشوف وقوع اللابتوب نفسه.

**س1: alert ممكن يكون false positive؟**
ج: آه، مثلاً ReplicaDown اشتغل مرة بالغلط قبل ما يكون في exporter، وسجلناها. لهيك في `for:` مدة على كل rule.

**س2: ليش ما في monitoring على السيرفر؟**
ج: السيرفر مشترك وذاكرته محدودة (7.6 GB بدون swap). node_exporter بس، و Prometheus على اللابتوب. الحل الصح:
Prometheus على host مستقل.

**س3: شو بيصير إذا الـ tunnel وقع؟**
ج: MySQLDown بيشتغل (جرّبناه)، لأنه من وجهة نظر الـ monitoring الـ DB صار مش reachable.

---

## X1: Sharding

- **الحل:**
  - الـ shard key هو `store_id`، وكل متجر بكل صفوفه على shard واحد؛
  - shard 1 هو mysqld تاني على نفس السيرفر (port 3308)؛
  - directory `shard_map` على shard 0، مع cache 5 s و Redis invalidation؛
  - fence `store_shard_state` على كل shard؛
  - ids shard 1 من 10¹².
- **النقل:** 6 مراحل (incoming، copy، freeze، delta، verify، flip).
- **الأرقام:**
  - **201 → 1:** freeze 9.5 s، و 119 checkout بدون ضياع أو تكرار، و 25 × 503 مع Retry-After، وأطول فجوة 10.8 s.
  - **200 → 1:** freeze 6.2 s، 490 طلب.
  - **الرجعة:** 8.2 s.
  - **بالـ rehearsal المحلي:** 184 ms.
  - **flag on = flag off:** 287/287، و 283 + 4 skipped.
- **ليش مش البدائل:**
  - **hash sharding:** نقل متجر واحد صعب، وكل query متجر بتصير scatter.
  - **sharding بالـ customer:** الـ checkout بيصير distributed transaction.
  - **Vitess/ProxySQL:** أكبر من مشروع ومن ذاكرة السيرفر.
- **الحدود:**
  - **نفس الـ host:** capacity، مش availability.
  - **shard 1 بدون replica:** قراءته من الـ primary تبعه.
  - **الـ freeze:** ثواني بدل أقل من ثانية، بسبب الـ tunnel.
  - **الأحداث:** add_to_cart events ممكن تضيع وقت الـ freeze.

**س1: شو بيمنع كتابة على النسخة القديمة بعد الـ flip؟**
ج: الـ fence. كل transaction كتابة بتقرا `store_shard_state` بـ `FOR SHARE` على نفس الـ shard. إذا `moved`، بترفض
وبتعمل retry على الـ shard الجديد. الـ cache ممكن يكون قديم، بس الـ fence بالـ DB نفسه.

**س2: ليش الـ freeze أخد 9.5 s مش 184 ms؟**
ج: مراحل الـ delta والـ verify بتبعت checksum queries صغيرة ورا بعض، كل وحدة round trip ~100 ms عبر الـ tunnel. محلياً
كل وحدة أقل من 1 ms. تشغيل الـ mover على السيرفر نفسه بيرجّعها تحت الثانية (ما جرّبناه live).

**س3: شو صار لما النقل لـ shard 0 وقف؟ وليش ما عملتوا rollback؟**
ج: وقف عند أول كتابة لأنه الـ mover ما عنده صلاحية كتابة صفوف على shard 0، وهاد مقصود. الـ rollback كان رح يمسح كل
نسخة 201 على shard 0. هلأ في guard بيرفضه بهاي الحالة، ومجرّب محلياً بالاتجاهين (28/28).

---

## X2: Replica و GTID

- **الحل:**
  - GTID online بدون restart؛
  - CLONE (53 s)؛
  - replication بـ auto-position فوق TLS؛
  - `super_read_only`؛
  - memory cap 800M مع `OOMScoreAdjust=900`.
- **الأرقام:**
  - **lag:** p50 3.6 ms، p95 7.9 ms، max 53.4 ms.
  - **GMV من الـ replica:** 866.9 ms مقابل 615.1 ms من الـ primary (ILS، warm).
  - **fallback لما الـ replica واقفة:** median 1552 ms.
- **الـ GTID guard:** قبل القراءة منقرا الـ GTID set تبع الـ primary وقت الطلب، ومنستنى الـ replica توصله
  (`WAIT_FOR_EXECUTED_GTID_SET`، أقصى 1 s). إذا ما وصلت، الـ primary بيجاوب.
- **الحادثة الحقيقية (28 Dec):**
  - **السبب:** count مضبوط على الـ replica عبّى الـ pool، والـ kernel قتل الـ replica جوا الـ cgroup تبعها.
  - **الرجوع:** systemd رجّعها، والـ replication كمّل، والـ primary ما تأثّر.
  - **الإصلاح:** الـ pool صار 384M.
- **الحدود:**
  - **مش HA:** replication، ما في failover أوتوماتيكي، ونفس الـ host.
  - **الـ cold call:** أول تقرير بعد restart أخد 2.5 s (الهدف 2 s).

**س1: ليش قلتو إنه الـ replica "مش أقدم من الـ primary"؟ هاد مستحيل مع async.**
ج: الصياغة الدقيقة: التقرير متسق مع الـ GTID set اللي كان عند الـ primary لحظة بداية الطلب. أي transaction انعمل
commit قبل الطلب موجود بالتقرير. الـ transactions اللي صارت بعد ما بنضمنها.

**س2: إذا الـ replica أسرع بالـ statement، ليش التقرير أبطأ؟**
ج: لأنه الـ guard بيكلّف 2 round trips (~200 ms عبر الـ tunnel). اخترنا الاتساق مقابل 200 ms، وضلّينا تحت الـ 2 s
وهو warm.

**س3: الـ OOM ممكن يقتل الـ primary؟**
ج: ممكن، إذا صار نقص ذاكرة على كل الـ host، لأنه الـ primary بدون cap. الـ cap والـ OOM priority بيقللوا الخطر،
والحادثة الحقيقية بيّنت هالإشي مرة وحدة، بس ما بتضمنه.

---

## X3: Elasticsearch

- **المشكلة:** `LIKE '%word%'` ما بيستعمل index، وما بيلاقي typos أو كلمتين مش جنب بعض.
- **الحل:**
  - ES بيرتّب ويرجّع ids؛
  - MySQL بيرجّع الصفوف مع `store_id = ?`، فالـ isolation مش معتمد على ES؛
  - fallback لـ LIKE إذا ES وقع؛
  - sync: write-through مع incremental sync على `products.updated_at`.
- **الأرقام:**
  - **marketplace:** p50 من 52.1 لـ 6.0 ms؛
  - **typos:** 11 query بدون نتائج صاروا 0؛
  - **fallback drill:** 226/226 request رجعوا 200.
- **ليش مش FULLTEXT؟** ما بيعالج typos، وبيغيّر معنى البحث لكلمات كاملة.
- **الحدود:**
  - ES ممكن يكون متأخر شوي عن MySQL بين الـ syncs؛
  - المنتج اللي `is_active=0` أو المحذوف بينفلتر بتلات طبقات: filter بالـ ES، و `is_active = 1` بالـ hydrate من
    MySQL، و `is_active = 1` بالـ LIKE fallback. في test (`search-es.test.ts`).

**س1: إذا ES رجّع id لمتجر تاني؟**
ج: الـ SQL بعده عليه `store_id = ?`، فالصف ما بيرجع. الـ isolation بالـ SQL، مش بالـ ES.

**س2: كيف بتعرف إنه ES مش قديم؟**
ج: write-through مع كل تعديل، و sync دوري على `updated_at`. أي فرق بيكون بين sync والتاني.

**س3: شو بيصير لو ES بطيء مش واقف؟**
ج: في timeout و circuit breaker، فالطلب بيروح لـ LIKE.

---

## X4: Kibana

- **الحل:** dashboardين، واحد للـ search analytics وواحد لطلبات آخر 90 يوم.
- **الحدود:** Kibana للتحليل، مش مصدر الحقيقة. الأرقام المالية من MySQL.

**س1: من وين داتا الطلبات بـ Kibana؟**
ج: sync من MySQL (`db/x3/orders.mts`)، مش من الـ app مباشرة.

**س2: ليش ما حطيتوا dashboards بـ Grafana بس؟**
ج: Grafana للـ metrics (أرقام عبر الزمن)، و Kibana للـ documents والـ search (شو الناس بتدوّر).

**س3: كيف بنعيد بناء الـ dashboards؟**
ج: من `ops/search/kibana/souqly-dashboards.ndjson` (2 dashboards، 17 Lens، 2 data views)، بـ
`bash ops/search/kibana/import.sh`. التعليمات بـ `docs/search.md`، والـ screenshots بـ `evidence/x3/`.

---

## نقاط الضعف بالتقرير (حضّر جوابها)

| النقطة | الجواب الصادق |
|---|---|
| كل إشي على سيرفر واحد | صح. الـ replica والـ shard بيوضّحوا التقنية، مش HA ولا capacity حقيقية. |
| الـ tunnel بكل رقم | حطينا server time جنب الـ client time. الـ counts (مش الأوقات) ما بتتأثر. |
| "data loss 0" | من دريل واحد على 12 صف. الطريقة مثبتة، مش الضمان. |
| 24/24 صفحة | warm. أول تقرير admin بعد restart أخد 2.5 s، وهو فوق الهدف. |
| الـ 68M | رقم من الملاحظات الأولى، بدون مصدر. صحّحناه بـ counts مضبوطة (71.9M). |
| OOM | حادثة حقيقية بالـ replica. الـ cap حصرها، بس ما في ضمان للـ primary. |
| Monitoring على اللابتوب | ما بيشوف وقوع اللابتوب. watchdog بيساعد جزئياً. |
| shard 1 بدون replica | جزء shard 1 بالـ GMV من الـ primary تبعه. مكتوب بالـ Limitations. |
| الـ rollback كان خطير | ضفنا guard وجرّبناه محلياً 28/28. ما جرّبناه على السيرفر. |
| مساهمات الفريق | الجدول بيتعبّى من الفريق. كل واحد لازم يشرح جزأه. |
| الأسرار | فحصنا كل تاريخ الـ git: ولا secret حقيقي (17 قيمة محلية، 0 بالتاريخ). |
