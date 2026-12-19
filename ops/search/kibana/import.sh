#!/bin/bash
# Load the Souqly Kibana objects (overwrite). _bulk_create treats them as the current version (the ndjson carries no
# migration version, so the import API would try to migrate them from 7.x and fail). Uses the elastic password from
# ops/search/.env without printing it.
set -euo pipefail
cd "$(dirname "$0")"
PW=$(grep '^ELASTIC_PASSWORD=' ../.env | cut -d= -f2-)
python -c "import json,sys; print(json.dumps([json.loads(l) for l in open('souqly-dashboards.ndjson', encoding='utf-8')]))" >/tmp/souqly-kibana.json
curl -s -u "elastic:$PW" -H 'kbn-xsrf: true' -H 'Content-Type: application/json' \
  -X POST 'http://127.0.0.1:5601/api/saved_objects/_bulk_create?overwrite=true' --data-binary @/tmp/souqly-kibana.json |
  python -c "import json,sys; r=json.load(sys.stdin); objs=r.get('saved_objects', []); bad=[o for o in objs if 'error' in o]; print('created', len(objs)-len(bad), 'of', len(objs)) if objs else print(str(r)[:300]); [print(' error', o['type'], o['id'], o['error']) for o in bad]"
rm -f /tmp/souqly-kibana.json
