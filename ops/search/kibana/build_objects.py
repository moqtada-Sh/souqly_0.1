"""Build ops/search/kibana/souqly-dashboards.ndjson (X4): Kibana data views, Lens visualizations and two dashboards.

The dashboards are code: edit this file, run  python ops/search/kibana/build_objects.py  and import
(ops/search/kibana/import.sh, or Kibana -> Stack Management -> Saved objects -> Import, overwrite).

  Souqly - Search analytics   search-logs-* (one document per search, written by the API)
  Souqly - Orders, 90 days     orders alias (orders of the 90 days before the data anchor, db/x3/orders.mts)

One measure per chart (no second axis). String fields of search-logs-* are dynamic (text + .keyword).
"""
import json
from pathlib import Path

objects = []


def data_view(id_, title, time_field, name):
    objects.append({"type": "index-pattern", "id": id_, "attributes": {"title": title, "timeFieldName": time_field, "name": name}})


def col_date(field):
    return {"label": field, "dataType": "date", "operationType": "date_histogram", "sourceField": field,
            "isBucketed": True, "scale": "interval", "params": {"interval": "auto", "includeEmptyRows": True}}


def col_terms(field, label, order_col, size=10):
    return {"label": label, "dataType": "string", "operationType": "terms", "sourceField": field, "isBucketed": True,
            "scale": "ordinal", "params": {"size": size, "orderBy": {"type": "column", "columnId": order_col},
                                            "orderDirection": "desc", "otherBucket": False, "missingBucket": False}}


def col_count(label, kql=None):
    c = {"label": label, "dataType": "number", "operationType": "count", "sourceField": "___records___",
         "isBucketed": False, "scale": "ratio", "params": {"emptyAsNull": False}, "customLabel": True}
    if kql:
        c["filter"] = {"query": kql, "language": "kuery"}
    return c


def col_metric(op, field, label, extra=None):
    c = {"label": label, "dataType": "number", "operationType": op, "sourceField": field, "isBucketed": False,
         "scale": "ratio", "customLabel": True, "params": extra or {}}
    return c


def lens(id_, title, dv, vis_type, columns, order, visualization, query=""):
    objects.append({
        "type": "lens", "id": id_,
        "attributes": {
            "title": title, "visualizationType": vis_type,
            "state": {
                "datasourceStates": {"formBased": {"layers": {"l1": {"columns": columns, "columnOrder": order, "incompleteColumns": {}}}}},
                "visualization": visualization,
                "query": {"query": query, "language": "kuery"}, "filters": [],
            },
        },
        "references": [{"type": "index-pattern", "id": dv, "name": "indexpattern-datasource-layer-l1"}],
    })
    return id_


def metric(id_, title, dv, column, query=""):
    return lens(id_, title, dv, "lnsMetric", {"m": column}, ["m"],
                {"layerId": "l1", "layerType": "data", "metricAccessor": "m"}, query)


def bars(id_, title, dv, time_field, split_field, split_label, value, stacked=True, line=False, query=""):
    cols = {"t": col_date(time_field), "s": col_terms(split_field, split_label, "v", 6), "v": value}
    series = "line" if line else ("bar_stacked" if stacked else "bar")
    vis = {"preferredSeriesType": series, "legend": {"isVisible": True, "position": "bottom"},
           "valueLabels": "hide", "fittingFunction": "None",
           "layers": [{"layerId": "l1", "layerType": "data", "seriesType": series, "xAccessor": "t",
                       "splitAccessor": "s", "accessors": ["v"]}]}
    return lens(id_, title, dv, "lnsXY", cols, ["s", "t", "v"], vis, query)


def table(id_, title, dv, field, label, value, query="", size=10):
    cols = {"k": col_terms(field, label, "v", size), "v": value}
    vis = {"layerId": "l1", "layerType": "data", "columns": [{"columnId": "k"}, {"columnId": "v"}]}
    return lens(id_, title, dv, "lnsDatatable", cols, ["k", "v"], vis, query)


def donut(id_, title, dv, field, label, value):
    cols = {"k": col_terms(field, label, "v", 6), "v": value}
    vis = {"shape": "donut", "layers": [{"layerId": "l1", "layerType": "data", "primaryGroups": ["k"], "metrics": ["v"],
                                         "numberDisplay": "percent", "categoryDisplay": "default", "legendDisplay": "default"}]}
    return lens(id_, title, dv, "lnsPie", cols, ["k", "v"], vis)


def dashboard(id_, title, description, panels, time_from, time_to):
    """panels: [(lens_id, x, y, w, h)] on Kibana's 48-column grid."""
    pj, refs = [], []
    for i, (lid, x, y, w, h) in enumerate(panels):
        pj.append({"type": "lens", "panelIndex": f"p{i}", "gridData": {"x": x, "y": y, "w": w, "h": h, "i": f"p{i}"},
                   "embeddableConfig": {"enhancements": {}}, "panelRefName": f"panel_p{i}"})
        refs.append({"type": "lens", "id": lid, "name": f"p{i}:panel_p{i}"})
    objects.append({
        "type": "dashboard", "id": id_,
        "attributes": {
            "title": title, "description": description, "panelsJSON": json.dumps(pj),
            "optionsJSON": json.dumps({"useMargins": True, "syncColors": True, "syncCursor": True, "hidePanelTitles": False}),
            "timeRestore": True, "timeFrom": time_from, "timeTo": time_to, "refreshInterval": {"pause": True, "value": 0},
            "kibanaSavedObjectMeta": {"searchSourceJSON": json.dumps({"query": {"query": "", "language": "kuery"}, "filter": []})},
        },
        "references": refs,
    })


# ---------------- search analytics ----------------
SL = "souqly-dv-search-logs"
data_view(SL, "search-logs-*", "@timestamp", "Souqly search logs")
s1 = metric("souqly-search-total", "Searches", SL, col_count("Searches"))
s2 = metric("souqly-search-fallbacks", "MySQL fallback (logged only while ES is up; outages: Grafana)", SL, col_count("Fallbacks", 'engine.keyword : "mysql-fallback"'))
s3 = metric("souqly-search-zero", "Searches with no result", SL, col_count("Zero results", "results : 0"))
s4 = metric("souqly-search-p95", "p95 search time (ms, API)", SL, col_metric("percentile", "ms", "p95 ms", {"percentile": 95}))
s5 = bars("souqly-search-by-engine", "Searches over time by engine", SL, "@timestamp", "engine.keyword", "Engine", col_count("Searches"))
s6 = bars("souqly-search-p95-engine", "p95 search time by engine (ms)", SL, "@timestamp", "engine.keyword", "Engine",
          col_metric("percentile", "ms", "p95 ms", {"percentile": 95}), line=True)
s7 = table("souqly-search-top", "Top searches", SL, "q.keyword", "Query", col_count("Searches"))
s8 = table("souqly-search-zero-top", "Searches that found nothing (catalog gaps)", SL, "q.keyword", "Query", col_count("Searches"), "results : 0")
s9 = donut("souqly-search-scope", "Marketplace vs in-store", SL, "scope.keyword", "Scope", col_count("Searches"))
dashboard("souqly-dash-search", "Souqly - Search analytics",
          "X3: every search the API answers (engine es, mysql or mysql-fallback). Written by backend/src/search/es.ts.",
          [(s1, 0, 0, 12, 7), (s2, 12, 0, 12, 7), (s3, 24, 0, 12, 7), (s4, 36, 0, 12, 7),
           (s5, 0, 7, 24, 13), (s6, 24, 7, 24, 13),
           (s7, 0, 20, 18, 14), (s8, 18, 20, 18, 14), (s9, 36, 20, 12, 14)],
          "now-24h", "now")

# ---------------- orders, 90 days ----------------
OD = "souqly-dv-orders"
data_view(OD, "orders", "created_at", "Souqly orders (90 days before the data anchor)")
o1 = metric("souqly-orders-count", "Orders", OD, col_count("Orders"))
o2 = metric("souqly-orders-stores-active", "Stores with orders", OD, col_metric("unique_count", "store_id", "Stores"))
o3 = metric("souqly-orders-cancel", "Cancelled or refunded", OD, col_count("Cancelled or refunded", 'status : ("cancelled" or "refunded")'))
o4 = bars("souqly-orders-by-status", "Orders per day by status", OD, "created_at", "status", "Status", col_count("Orders"))
o5 = bars("souqly-orders-gmv", "GMV per day by currency", OD, "created_at", "currency", "Currency",
          col_metric("sum", "total", "GMV"), line=True)
o6 = donut("souqly-orders-channel", "Orders by channel", OD, "channel", "Channel", col_count("Orders"))
o7 = table("souqly-orders-stores", "Top stores by orders", OD, "store_id", "Store id", col_count("Orders"))
o8 = table("souqly-orders-countries", "Orders by shipping country", OD, "shipping_country", "Country", col_count("Orders"))
dashboard("souqly-dash-orders", "Souqly - Orders, 90 days",
          "X4: every order of the 90 days before the data anchor (REPORT_ANCHOR 2026-09-12), loaded by db/x3/orders.mts.",
          [(o1, 0, 0, 16, 7), (o2, 16, 0, 16, 7), (o3, 32, 0, 16, 7),
           (o4, 0, 7, 24, 14), (o5, 24, 7, 24, 14),
           (o6, 0, 21, 14, 14), (o7, 14, 21, 17, 14), (o8, 31, 21, 17, 14)],
          "2026-06-14T00:00:00.000Z", "2026-09-13T00:00:00.000Z")

out = Path(__file__).parent / "souqly-dashboards.ndjson"
out.write_text("".join(json.dumps(o) + "\n" for o in objects), encoding="utf-8")
print(f"wrote {out} ({len(objects)} objects)")
