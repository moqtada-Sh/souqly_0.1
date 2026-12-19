# T07 off-site copy, first pull (19 Dec 2026)

Run by the server admin from WSL (Ubuntu) on the laptop: `SOUQLY_SSH=dbadmin@<server> bash ops/backup/offsite-pull.sh`.

```
2026-12-19 16:26:42 UTC offsite-pull files=200 total=6.72 GiB downloaded=200 (6878 MiB) pruned=0 sha256_bad=0 seconds=736 dumps=shopdb_full-2026-12-18-0030.sql.gz shopdb_full-2026-12-19-0030.sql.gz
```

- **Where:** `/home/moqtada/souqly-offsite` inside WSL's virtual disk (the script used WSL's `$HOME`), i.e. on the
  laptop's own disk, outside the repo. Not moved to `C:\Users\moqta\souqly-offsite`: the laptop has ~14 GB free and
  moving 6.8 GB out of WSL would not shrink WSL's disk until it is compacted. The script now prints its destination,
  refuses a path inside a git work tree, and documents that the same shell (or `SOUQLY_OFFSITE_DIR`) must be used
  every time.
- **Re-verified on the laptop** (every file against the server's manifest, 16:45 UTC): 200 files, sha256_bad=0, 19 s.
- **Repo clean:** `git status` shows no dump, binlog or manifest; no `*.sql.gz*` / `binlog.0*` file under the repo.
- **Content:** 2 dumps (18 and 19 Dec, 3.56 GiB with their .sha256/.info) + **194 binlogs, binlog.000114–000307,
  3.15 GiB**.

## Why 6.72 GiB and not ~3.6

The copy keeps what is needed to recover to *now* from either of the two dumps: the older dump (18 Dec 00:30) starts
at `binlog.000114`, so every binlog from there on is part of its PITR chain. Most of the 3.15 GiB was written on 18 Dec
(the T06 events copy: files of ~103 MiB such as binlog.000187 and 000201); today's 15-minute files are tiny. (The
server's own `kept_from=binlog.000110` is the position of its oldest kept dump, 17 Dec, which the off-site copy does
not keep.)

Keeping only the binlogs after the newest dump would halve the copy but make the older dump a plain full restore with
no way forward to the present. The retention stays as it is: after tonight's dump the 18 Dec dump leaves the newest-2,
and the next pull deletes it and every binlog before `binlog.000244` (the 19 Dec dump's position).
