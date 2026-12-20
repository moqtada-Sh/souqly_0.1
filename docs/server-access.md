# Server access (SSH)

The course server is reached only over SSH (key login, user `dbadmin`). MySQL (3306), node_exporter (9100) and the
X2 replica (3307, from 20 Dec) listen on 127.0.0.1 only; the laptop reaches them through local forwards in the tunnel.

## Ports

| Port | Why | Since |
|---|---|---|
| 22 | default SSH | server setup |
| 443 | second SSH port: the university network blocks outgoing port 22 but lets 443 through | 20 Dec 2026 |

Port 443 works from any network, so every command in these docs uses it (`ssh -p 443`, `scp -P 443`; note the
capital P for scp). From a network that allows 22 the same commands work without the flag.

```bash
# the tunnel (WSL Ubuntu, where the key lives)
ssh -p 443 -N -L 13306:127.0.0.1:3306 -L 19100:127.0.0.1:9100 -L 13307:127.0.0.1:3307 dbadmin@<server>
# copying a file
scp -P 443 <file> dbadmin@<server>:/tmp/
```

## The change (20 Dec 2026)

1. Hetzner Cloud Console → Firewalls → `firewall-1`: inbound rule TCP 443, source Any IPv4 + Any IPv6.
2. On the server, `/etc/ssh/sshd_config.d/10-ports.conf`:
   ```
   Port 22
   Port 443
   ```
   Both lines are needed: once a `Port` line exists, sshd stops adding the default 22 by itself.
3. `sudo sshd -t` (syntax check, prints nothing when clean), then
   `sudo systemctl daemon-reload && sudo systemctl restart ssh.socket`. Ubuntu starts sshd through socket
   activation; the systemd generator reads the `Port` lines on daemon-reload and makes `ssh.socket` listen on both.
4. Check: `sudo ss -ltnp | grep -E ':(22|443|3306) '` → sshd on `0.0.0.0:22`, `0.0.0.0:443`, `[::]:22`,
   `[::]:443`; mysqld still on `127.0.0.1:3306` only.

Keep the current session open while changing SSH, and test a new login on each port from a second terminal before
closing it.

Exposure: 443 gets the same sshd as 22 (same keys, same settings), so the attack surface is the same daemon on one
more port. Nothing else listens on 443 (no web server on this host).

## Rollback

```bash
# on the server, from a session on port 22 (closing 443 cuts a session that came in on 443 once it reconnects)
sudo rm /etc/ssh/sshd_config.d/10-ports.conf
sudo sshd -t && sudo systemctl daemon-reload && sudo systemctl restart ssh.socket
sudo ss -ltnp | grep sshd          # only :22 left
```
Then remove the TCP 443 rule from `firewall-1` in the Hetzner console. Without the file, sshd is back on its default
port 22 only.
