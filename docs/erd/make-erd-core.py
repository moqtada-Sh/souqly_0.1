"""Core ERD for the report (docs/erd/erd-core.svg), drawn on a fixed 3-column grid so it stays readable at page width.
The full ERD (all 15 tables, every column) is docs/erd/erd.svg, generated from the server schema (docs/erd.md).
Columns come from db/schema/souqly_final_schema.sql; only keys and the columns the report talks about are shown.
Solid line = real FOREIGN KEY; dashed = a link in the data without a constraint. "FK stores" on a row = a real FK to
stores.id (drawn as a label, not a line, so ten lines do not cross the page).
    python docs/erd/make-erd-core.py
"""
from pathlib import Path

W, HEAD, ROW, GAP = 270, 30, 24, 34
X = [10, 340, 670]
FONT = "Segoe UI, Arial, sans-serif"

T = {  # name: [(column, tag, note)]
    "tenants": [("id", "PK", ""), ("name", "", "")],
    "stores": [("id", "PK", ""), ("tenant_id", "FK", ""), ("slug", "", ""), ("currency", "", "report per currency")],
    "store_order_seq": [("store_id", "PK, FK stores", ""), ("next_seq", "", "gap-free numbers (T04)")],
    "shard_map": [("store_id", "PK, FK stores", ""), ("shard_id", "FK shards", ""), ("state, version", "", "directory (X1)")],
    "store_shard_state": [("store_id", "PK, FK stores", ""), ("state", "", "fence on each shard"), ("moved_to", "", "")],
    "users": [("id", "PK", ""), ("role", "", "customer/merchant/admin"), ("store_id", "FK stores", ""), ("customer_id", "FK", "")],
    "customers": [("id", "PK", ""), ("store_id", "FK stores", ""), ("tenant_id", "no FK", ""), ("email", "", "")],
    "orders": [("id", "PK", ""), ("store_id", "FK stores", ""), ("customer_id", "FK", ""), ("order_number", "", "S201-00000001"),
               ("status, total", "", ""), ("created_at", "", "indexed (T02)")],
    "payments": [("id", "PK", ""), ("order_id", "FK", ""), ("status, amount", "", "")],
    "products": [("id", "PK", ""), ("store_id", "FK stores", ""), ("price, stock_qty", "", "locked FOR UPDATE"), ("is_active", "", "")],
    "order_items": [("id", "PK", ""), ("order_id", "FK", ""), ("product_id", "FK", ""), ("quantity, unit_price", "", "")],
    "idempotency_keys": [("store_id", "PK, FK stores", ""), ("idem_key", "PK", ""), ("request_hash", "", ""), ("order_id", "FK", "")],
    "events": [("id, occurred_at", "PK", "monthly partitions (T06)"), ("store_id", "no FK", ""), ("customer_id", "no FK", ""),
               ("product_id, order_id", "no FK", ""), ("event_type", "", "")],
}
COLS = [
    ["tenants", "stores", "store_order_seq", "shard_map", "store_shard_state"],
    ["users", "customers", "orders", "payments"],
    ["products", "order_items", "idempotency_keys", "events"],
]
# fixed tops where alignment matters (orders next to order_items)
TOP = {"tenants": 10, "users": 10, "products": 10, "orders": 340, "order_items": 340}

box = {}
for c, names in enumerate(COLS):
    y = 10
    for n in names:
        y = max(y, TOP.get(n, y))
        h = HEAD + ROW * len(T[n])
        box[n] = (X[c], y, W, h)
        y += h + GAP
H = max(y + h for (_, y, _, h) in box.values()) + 10

def esc(s): return s.replace("&", "&amp;").replace("<", "&lt;")
out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {X[2] + W + 10} {H}" font-family="{FONT}">',
       '<style>.t{font-size:15px;font-weight:600}.c{font-size:13.5px}.k{font-size:11.5px;fill:#5a6275}'
       '.n{font-size:11.5px;fill:#5a6275;font-style:italic}.l{stroke:#3d4658;stroke-width:1.6;fill:none}'
       '.d{stroke:#8a93a6;stroke-width:1.6;fill:none;stroke-dasharray:6 4}.m{font-size:12px;fill:#3d4658;font-weight:600}</style>']

def row_y(n, col):
    x, y, w, h = box[n]
    i = [r[0] for r in T[n]].index(col)
    return y + HEAD + ROW * i + ROW / 2

def line(x1, y1, x2, y2, dashed=False, a="1", b="N", pts=None):
    p = pts or [(x1, y1), (x2, y2)]
    d = "M" + " L".join(f"{px:.0f},{py:.0f}" for px, py in p)
    out.append(f'<path class="{"d" if dashed else "l"}" d="{d}"/>')
    (sx, sy), (ex, ey) = p[0], p[-1]
    (nx, ny), (px_, py_) = p[1], p[-2]
    def lab(x, y, tx, ty, s, side):
        dx, dy = tx - x, ty - y; L = max((dx * dx + dy * dy) ** 0.5, 1)
        ox, oy = x + dx / L * 14, y + dy / L * 14
        if abs(dy) > abs(dx):  # vertical: start label right of the line, end label left of it
            ox += 7 if side == 0 else -7 - 8 * len(s); oy += 4
        else:
            oy += -6
        out.append(f'<text class="m" x="{ox:.0f}" y="{oy:.0f}">{s}</text>')
    lab(sx, sy, nx, ny, a, 0); lab(ex, ey, px_, py_, b, 1)

# lines (FK: parent "1" -> child "N")
bx = lambda n: box[n]
def bottom(n): x, y, w, h = bx(n); return x + w / 2, y + h
def top(n): x, y, w, h = bx(n); return x + w / 2, y
line(*bottom("tenants"), *top("stores"))                                   # stores.tenant_id
cx, cy = top("customers"); ux, uy = bottom("users")
line(cx, cy, ux, uy, a="1", b="0..1")                                      # users.customer_id
line(*bottom("customers"), *top("orders"))                                 # orders.customer_id
line(*bottom("orders"), *top("payments"))                                  # payments.order_id
line(box["orders"][0] + W, row_y("orders", "id"), box["order_items"][0], row_y("order_items", "order_id"))
line(*bottom("products"), *top("order_items"))                             # order_items.product_id
ox = box["orders"][0] + W; oy = row_y("orders", "status, total")
ix = box["idempotency_keys"][0]; iy = row_y("idempotency_keys", "order_id")
line(0, 0, 0, 0, pts=[(ox, oy), (ox + 25, oy), (ox + 25, iy), (ix, iy)])  # idempotency_keys.order_id
# dashed: events.customer_id -> customers (no FK)
ex = box["events"][0]; ey = row_y("events", "customer_id")
cxr = box["customers"][0] + W; cyr = row_y("customers", "id")
line(0, 0, 0, 0, dashed=True, pts=[(cxr, cyr), (cxr + 40, cyr), (cxr + 40, ey), (ex, ey)])

for n, (x, y, w, h) in box.items():
    out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="4" fill="#fff" stroke="#3d4658" stroke-width="1.4"/>')
    out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{HEAD}" rx="4" fill="#e6e9f0" stroke="#3d4658" stroke-width="1.4"/>')
    out.append(f'<text class="t" x="{x + 10}" y="{y + 20}">{esc(n)}</text>')
    for i, (col, tag, note) in enumerate(T[n]):
        ry = y + HEAD + ROW * i
        if i: out.append(f'<line x1="{x}" y1="{ry}" x2="{x + w}" y2="{ry}" stroke="#d5d9e2"/>')
        bold = ' font-weight="600"' if "PK" in tag else ""
        out.append(f'<text class="c" x="{x + 10}" y="{ry + 16.5}"{bold}>{esc(col)}</text>')
        right = tag + (" · " if tag and note else "") + note
        cls = "n" if note and not tag else "k"
        out.append(f'<text class="{cls}" x="{x + w - 8}" y="{ry + 16.5}" text-anchor="end">{esc(right)}</text>')
out.append("</svg>")
Path(__file__).with_name("erd-core.svg").write_text("\n".join(out), encoding="utf-8")
print("docs/erd/erd-core.svg", X[2] + W + 10, "x", H)
