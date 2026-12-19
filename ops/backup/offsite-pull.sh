#!/bin/bash
# Off-site copy of the backups on the laptop's disk (T07, decision 19 Dec 2026: option b).
# Pulls the newest 2 dumps (+ .sha256 + .info) and the binlogs from the older dump's position on, verifies every file's
# sha256 against the server's manifest, and keeps only what the manifest lists (older dumps and binlogs are deleted
# locally). Files already present with the right sha256 are not downloaded again.
#
#   SOUQLY_SSH=dbadmin@<server> bash ops/backup/offsite-pull.sh       (Git Bash or Linux; ssh and tar on PATH)
#   SOUQLY_OFFSITE_DIR=...   destination (default: $HOME/souqly-offsite, outside the repo)
#   Where $HOME is depends on the shell: Git Bash -> C:\Users\<you>\souqly-offsite; WSL -> /home/<you>/souqly-offsite,
#   which lives inside WSL's virtual disk (ext4.vhdx, still on the laptop's own disk). Both are valid off-site copies;
#   use the same shell every time (or set SOUQLY_OFFSITE_DIR) so the pull finds the files it already has.
#   The current copy (19 Dec 2026) is in WSL: /home/moqtada/souqly-offsite.
#
# Two SSH calls (manifest, then one tar stream), each running one read-only script on the server through sudo -n
# (see souqly-offsite-export.sh). Never between 00:15 and 01:00 UTC (the nightly dump).
set -euo pipefail
DEST=${SOUQLY_OFFSITE_DIR:-$HOME/souqly-offsite}
# SOUQLY_SSH_CMD / SOUQLY_EXPORT exist for the local test (ops/backup/test/test-offsite.sh) only.
REMOTE=(${SOUQLY_SSH_CMD:-ssh ${SOUQLY_SSH:?set SOUQLY_SSH=user@host}})
EXPORT=${SOUQLY_EXPORT:-sudo -n /usr/local/bin/souqly-offsite-export.sh}
MIN_FREE_GB=5

now=$((10#$(date -u +%H%M)))
if ((now >= 15 && now < 100)); then
  echo "refusing: 00:15-01:00 UTC is the nightly backup window" >&2
  exit 1
fi
mkdir -p "$DEST/dumps" "$DEST/binlog" "$DEST/incoming"
# Backups never go inside a git work tree (they hold every customer row).
if git -C "$DEST" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "refusing: $DEST is inside a git repository" >&2
  exit 1
fi
echo "destination: $(cd "$DEST" && pwd)"
START=$(date +%s)

# 1. manifest: "<sha256>  <bytes>  <path>"
"${REMOTE[@]}" "$EXPORT manifest" | tr -d '\r' >"$DEST/manifest.new"
grep -qE '^[0-9a-f]{64}  [0-9]+  (dumps|binlog)/' "$DEST/manifest.new" || {
  echo "bad manifest" >&2
  exit 1
}

# 2. what is missing or different locally
need=()
need_bytes=0
while read -r sum bytes path; do
  if [ -f "$DEST/$path" ] && [ "$(sha256sum "$DEST/$path" | cut -d' ' -f1)" = "$sum" ]; then continue; fi
  need+=("$path")
  need_bytes=$((need_bytes + bytes))
done <"$DEST/manifest.new"

free_kb=$(df -Pk "$DEST" | awk 'NR==2 {print $4}')
if ((need_bytes / 1024 + MIN_FREE_GB * 1024 * 1024 > free_kb)); then
  echo "refusing: need $((need_bytes / 1048576)) MiB + ${MIN_FREE_GB} GiB margin, $((free_kb / 1024)) MiB free" >&2
  exit 1
fi

# 3. one tar stream for everything missing, into incoming/, then verify each file before moving it in place
if [ "${#need[@]}" -gt 0 ]; then
  rm -rf "$DEST/incoming" && mkdir -p "$DEST/incoming"
  "${REMOTE[@]}" "$EXPORT tar ${need[*]}" | tar -xf - -C "$DEST/incoming"
  for path in "${need[@]}"; do
    want=$(awk -v p="$path" '$3 == p {print $1}' "$DEST/manifest.new")
    got=$(sha256sum "$DEST/incoming/$path" | cut -d' ' -f1)
    if [ "$got" != "$want" ]; then
      echo "sha256 MISMATCH: $path (kept in incoming/, not used)" >&2
      exit 1
    fi
  done
  for path in "${need[@]}"; do mv -f "$DEST/incoming/$path" "$DEST/$path"; done
fi

# 4. keep only what the manifest lists (= the newest 2 dumps and the binlogs they need)
pruned=0
for f in "$DEST"/dumps/* "$DEST"/binlog/*; do
  [ -f "$f" ] || continue
  rel=${f#"$DEST/"}
  if ! awk -v p="$rel" '$3 == p {found = 1} END {exit !found}' "$DEST/manifest.new"; then
    rm -f "$f"
    pruned=$((pruned + 1))
  fi
done
mv -f "$DEST/manifest.new" "$DEST/manifest.txt"

# 5. verify the whole copy (every file, not only the new ones) and report
bad=0
while read -r sum _ path; do
  [ "$(sha256sum "$DEST/$path" | cut -d' ' -f1)" = "$sum" ] || {
    echo "MISMATCH $path" >&2
    bad=$((bad + 1))
  }
done <"$DEST/manifest.txt"
files=$(wc -l <"$DEST/manifest.txt")
total=$(awk '{s += $2} END {printf "%.2f GiB", s / 1073741824}' "$DEST/manifest.txt")
line="$(date -u '+%F %T') UTC offsite-pull files=$files total=$total downloaded=${#need[@]} ($((need_bytes / 1048576)) MiB) pruned=$pruned sha256_bad=$bad seconds=$(($(date +%s) - START)) dumps=$(ls "$DEST"/dumps/*.sql.gz 2>/dev/null | xargs -n1 basename | tr '\n' ' ')"
echo "$line" | tee -a "$DEST/pull.log"
[ "$bad" -eq 0 ]
