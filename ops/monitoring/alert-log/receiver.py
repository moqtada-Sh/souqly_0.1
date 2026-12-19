"""Alertmanager webhook receiver for the Souqly monitoring stack (T09).

Appends one JSON line per alert in each notification to /data/alerts.jsonl and prints it, so
`docker compose logs alert-log` and data/alert-log/alerts.jsonl show exactly when an alert fired and resolved.
Standard library only; listens on :9095 inside the compose network (no published port).
"""
import json
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer

LOG = "/data/alerts.jsonl"


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        received = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        try:
            payload = json.loads(body)
        except ValueError:
            self.send_response(400)
            self.end_headers()
            return
        with open(LOG, "a", encoding="utf-8") as f:
            for a in payload.get("alerts", []):
                line = {
                    "received": received,
                    "status": a.get("status"),
                    "alertname": a.get("labels", {}).get("alertname"),
                    "severity": a.get("labels", {}).get("severity"),
                    "labels": a.get("labels", {}),
                    "summary": a.get("annotations", {}).get("summary"),
                    "runbook": a.get("annotations", {}).get("runbook"),
                    "startsAt": a.get("startsAt"),
                    "endsAt": a.get("endsAt"),
                }
                f.write(json.dumps(line) + "\n")
                print(f'{received} {line["status"]:8} {line["alertname"]} {line["summary"]}', flush=True)
        self.send_response(200)
        self.end_headers()

    def log_message(self, *args):  # keep stdout for the alert lines only
        pass


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", 9095), Handler).serve_forever()
