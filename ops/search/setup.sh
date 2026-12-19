#!/bin/bash
# One-shot setup for the souqly-search stack (run by the `setup` service; safe to run again).
# Passwords come from the environment (ops/search/.env) and are sent in request bodies, never printed.
set -euo pipefail
ES=http://elasticsearch:9200
call() { # call <method> <path> <json body>
  local code
  code=$(curl -s -o /tmp/out -w '%{http_code}' -u "elastic:$ELASTIC_PASSWORD" -X "$1" "$ES$2" \
    -H 'Content-Type: application/json' -d "$3")
  if [ "${code:0:1}" != 2 ]; then echo "FAILED $1 $2 -> $code: $(head -c 300 /tmp/out)"; exit 1; fi
  echo "ok $1 $2"
}

call POST /_security/user/kibana_system/_password "{\"password\":\"$KIBANA_SYSTEM_PASSWORD\"}"

# The API: search the products alias, write product docs (write-through), append search logs. Nothing else.
call PUT /_security/role/souqly_api '{
  "indices": [
    { "names": ["products", "products_v*"], "privileges": ["read", "index", "delete"] },
    { "names": ["search-logs-*"], "privileges": ["create_doc", "auto_configure"] }
  ]
}'
call PUT /_security/user/souqly_api "{\"password\":\"$ES_API_PASSWORD\",\"roles\":[\"souqly_api\"],\"full_name\":\"Souqly API\"}"

# The sync scripts (db/x3): create versioned indices, move aliases, bulk load. No cluster administration.
call PUT /_security/role/souqly_indexer '{
  "cluster": ["monitor"],
  "indices": [
    { "names": ["products", "products_v*", "orders", "orders-*", "search-logs-*"], "privileges": ["all"] }
  ]
}'
call PUT /_security/user/souqly_indexer "{\"password\":\"$ES_INDEXER_PASSWORD\",\"roles\":[\"souqly_indexer\"],\"full_name\":\"Souqly indexer\"}"
echo "setup done"
