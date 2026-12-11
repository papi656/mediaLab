# mediaLab — VPS runbook (Cloudflare Tunnel + Coolify)

**Status:** unrun. Every command below is written to be copy-pasteable, but nothing in
this file has been executed against the VPS yet. Verification steps say what the output
*must* be; if it differs, the step failed.

**Access is part of the deployment (D14), not an upgrade.** §5.2 creates the zero-trust
app in front of the hostname; §6 assumes its service token is exported; §6.11 is the check
that proves the gate is real.

**Shape:** one **server-wide** tunnel and one connector, one route per service, each app
published on `127.0.0.1:<port>` only. This repo adds a route and a loopback port — it runs
no connector and carries no ingress config file.

```
visitor ──TLS──▶ Cloudflare edge ──▶ Access policy (D14) ──▶ shared cloudflared
                no session → 302 to                          (Coolify resource, host network)
                <team>.cloudflareaccess.com                        │ http://127.0.0.1:4480
                                                                   ▼
                                                          docker NAT (peer = bridge gateway)
                                                                   ▼
                                                         mediaLab (uid 10001, /data bind mount)
```

Nothing listens on the VPS's public 80/443. There is no Traefik domain for this app and
no Let's Encrypt certificate — the shared tunnel is the ingress, and it has no inbound port.

---

## 1. Prerequisites

- The **shared tunnel already exists and is healthy.** One tunnel serves the whole server
  and exactly one connector runs on it; adding a second connector makes Cloudflare treat
  them as replicas and produces random `502`s. See `deploy/README.md`.
- `papi656.com` on Cloudflare, and the zone's nameservers already delegated.
- Coolify installed and reachable.
- ~5 minutes; no downtime concerns because nothing is serving yet.

If the shared tunnel does **not** exist yet, create it once **outside this repo** (fisheries
`deploy/README.md` documents the same steps in full):

```
Networking → Tunnels → Create a tunnel → Cloudflared   # name e.g. shared; copy the token
Coolify → + New → Cloudflared → TUNNEL_TOKEN=<token>  # Secret; keep network_mode: host
```

Then confirm Networking → Tunnels shows the tunnel **Healthy**. Do **not** install
`cloudflared` on the host, do not `cloudflared service install`, and do not add a
`cloudflared` service to this repo's `docker-compose.yml`: that was the old locally-managed
shape, and a second connector is the failure this design avoids.

## 2. Add this app's route

Networking → Tunnels → the shared tunnel → Routes → **Add route → Published application**.
(This UI has no "Public Hostname" tab any more; a public hostname is one kind of route.)

| Field | Value |
| --- | --- |
| Subdomain | `medialab` |
| Domain | `papi656.com` |
| Path | *(empty)* |
| Service type | `HTTP` |
| URL | `http://127.0.0.1:4480` |

Saving the route creates a DNS record of type **Tunnel** (a proxied CNAME to
`<tunnel-id>.cfargotunnel.com`). If a same-named **A record** to the VPS IP already exists,
delete it first: an A record sends traffic to Traefik, which has no router for this hostname
and answers `503`. There is no `cloudflared tunnel route dns` step — the dashboard is the
source of truth.

## 3. The loopback port

The container listens on `8000` internally; the host publishes it on **4480** because
`8000` is Coolify's own dashboard on this box. Each app gets its own port and its own route:

| App (hostname) | Host loopback port | Repo |
| --- | --- | --- |
| fisheries (`machli.papi656.com`) | `127.0.0.1:4478` | fisheries |
| knowledgeBase | `127.0.0.1:4479` | knowledgeBase |
| mediaLab (`medialab.papi656.com`) | `127.0.0.1:4480` | this repo |

`docker-compose.yml` defaults to `127.0.0.1:${MEDIALAB_PORT:-4480}:8000`. Never drop the
`127.0.0.1:` prefix — a bare `4480:8000` binds all interfaces and reopens the bypass.

## 4. Coolify: the app container

Create the app from this repo, **Dockerfile build pack**, and set:

| Setting | Value | Why |
| --- | --- | --- |
| Ports Exposes | `8000` | container port, for the Docker network only |
| Ports Mappings | `127.0.0.1:4480:8000` | the shared connector dials loopback; the internet cannot reach it. `4480` is this app's host-side allocation (§3); the container stays on `8000` |
| Domains | **none** | a Coolify domain would re-create a second ingress and a TLS redirect loop |
| Pre-deployment Command | `alembic upgrade head` | the schema is migrated against the **new** image with `/data` mounted, while the old container still serves, so a failing migration aborts the deploy instead of causing an outage (D7) |
| Persistent Storage | bind `/srv/medialab/data` → `/data` | survives `docker compose down -v` |
| Preview Deployments | off | a preview would claim the same loopback port |
| Autoscaling / replicas | off | in-process jobs, `--workers 1` |
| **Health check** | the image's own `HEALTHCHECK` — or, if Coolify insists on an HTTP check, `http://127.0.0.1:8000/health` **inside** the container | **never the public hostname**: once Access is in front (§5.2) that URL answers `302`, and Coolify would mark a healthy container unhealthy and restart it in a loop |

Pre-chown the host directory once, before the first deploy (the container runs as uid
10001 and cannot write a root-owned bind mount):

```bash
sudo mkdir -p /srv/medialab/data
sudo chown 10001:10001 /srv/medialab/data
ls -ln /srv/medialab/data          # expect: drwxr-xr-x 10001 10001
```

On Docker Desktop (macOS/Windows) the same step appears unnecessary because the file
sharing layer remaps ownership. That is a Desktop property, not a property of the image —
on Linux this chown is what stops `Permission denied` on `/data`.

### Environment variables

Set these in the Coolify UI. `backend/.env.example` is the annotated list; production
must not ship a `.env` file.

```
PROVIDER=fake                       # first deploy only; flip at step 7
SESSION_SECRET=<48 url-safe bytes>
ADMIN_PASSWORD_HASH=<bcrypt>
DAILY_BUDGET_USD=<number>           # mandatory when PROVIDER=openrouter
DATA_DIR=/data
STATIC_DIR=/app/static
RUN_MIGRATIONS_ON_START=0          # the pre-deployment command migrates; with 0 the
                                  #   container refuses to start on a stale schema
FORWARDED_ALLOW_IPS=<gateway>       # next section
COOKIE_SECURE=true
ENABLE_DOCS=0
ACCESS_ENABLED=1                    # D14: logout also ends the Cloudflare Access session
                                    #   (0 for a hostname with no Access app in front)

MAX_UPLOAD_MB=10                    # D4: per-file
MAX_REFERENCE_BYTES=41943040        # D4: 40 MiB across one job's references
STORAGE_WATERMARK_PCT=85            # D4: 507 for new work above this fill level
MAX_N_HARD_CAP=4
JOB_TIMEOUT_SECONDS=120              # provider HTTP timeout; raise it for slow models
SOFT_DELETE_RETENTION_DAYS=7
GC_INTERVAL_HOURS=6
```

`MAX_UPLOAD_MB`, `MAX_REFERENCE_BYTES` and `STORAGE_WATERMARK_PCT` are the D4 caps.
A blank value for any of them means "use the default" (the same rule as the optional
fields), so a half-filled Coolify form still boots.

### Find `FORWARDED_ALLOW_IPS`

The connector runs on the host (the Coolify Cloudflared resource), so its connection to
`127.0.0.1:4480` is NATed by Docker,
and the container sees the **bridge gateway** as the peer — not `127.0.0.1`. Measured:
`172.17.0.1` on the default bridge, `10.77.0.1` for a network with subnet `10.77.0.0/16`.

```bash
docker inspect <medialab-container> --format \
  '{{range $name, $net := .NetworkSettings.Networks}}{{$name}} gateway={{$net.Gateway}}{{"\n"}}{{end}}'
```

Put that gateway (the one whose network also fronts the published port — normally
Coolify's shared network) in `FORWARDED_ALLOW_IPS`. One address, never `*`: uvicorn trusts
`X-Forwarded-For` only from peers in this list, and the login rate limiter keys on the
resulting address.

If it is wrong, the symptom is precise: every visitor shares one rate-limit bucket, and
the failure log shows `peer=` and `cf-connecting-ip=` disagreeing.

## 5. Cloudflare dashboard: three settings, then Access

### 5.1 The settings

| Setting | Value | Why |
| --- | --- | --- |
| SSL/TLS → Edge Certificates → **Always Use HTTPS** | on | the session cookie is `Secure` + `__Host-`; plain HTTP must never be served |
| Speed → **Rocket Loader** | off | it rewrites scripts and breaks Vite SPAs |
| Caching → Cache Rules: `medialab.papi656.com/api/*` | **Bypass cache** | responses carry `Cache-Control: no-store`; do not rely on the edge to honour it |

### 5.2 Access — required (D14)

Cloudflare Zero Trust → **Access → Applications → Add an application → Self-hosted**:

| Field | Value |
| --- | --- |
| Application name | `mediaLab` |
| Application domain | `medialab.papi656.com`, path empty — the whole host, SPA *and* API |
| Session duration | **1 week.** Set this explicitly: Access's 24 h default would silently cap `SESSION_DAYS=7`, so the app cookie would outlive the edge session and every reload would re-prompt |
| Policy | `Allow` · Include · `Emails` → your address. One-time PIN or an SSO provider is the identity method; there are no other users |

Then **Access → Service Auth → Create service token** (`medialab-runbook`), and keep the
two halves on your workstation — every `curl` in §6 presents them:

```bash
tee ~/.config/medialab/access.env >/dev/null <<'EOF'
export CF_ACCESS_CLIENT_ID=<id>.access
export CF_ACCESS_CLIENT_SECRET=<secret>
EOF
chmod 600 ~/.config/medialab/access.env
```

The token is a **bearer credential for the hostname**: rotate it if the machine is lost,
never commit it. Uptime monitors need the same two headers, or they will record a `302`
as "down".

> **Two settings live in dashboards, not in git — set them explicitly.**
>
> 1. **Access session duration = 1 week.** The 24 h default silently caps
>    `SESSION_DAYS=7`: the app cookie outlives the edge session, so every reload after a
>    day re-prompts at the edge and the 7-day cookie is never the binding limit.
> 2. **Coolify's health check must not target the public hostname.** Behind Access that
>    URL answers `302`, so Coolify marks a perfectly healthy container unhealthy and
>    restarts it in a loop. Either keep the image's `HEALTHCHECK` (it probes
>    `http://127.0.0.1:8000/health` *inside* the container) or point an HTTP check at that
>    same loopback address — never at `medialab.papi656.com`. See §4.

Three rules that are easy to get wrong:

- **One Access app per hostname.** A route added in the Cloudflare dashboard with no
  Access app is public the moment it saves (§11).
- **Never a `Bypass` policy for `/api/*`.** The SPA is same-origin, so its `fetch` calls
  already carry `CF_Authorization`; a hole in the gate buys nothing and is permanent.
- **Keep the app password** (`ADMIN_PASSWORD_HASH` + the login form). Access is the outer
  gate; the app is the inner one, and the only thing that guards loopback traffic (D14).

Neither the 1-week session nor the health-check target is expressible in this repo: they
are dashboard fields, and both fail quietly rather than loudly. Re-check them after any
Access or Coolify change (§6.11 catches a missing policy; nothing catches a 24 h session
except a reload the next day).

## 6. Verification

Run in this order. Each line has one acceptable result.

Everything below goes through the edge, so it must present the Access service token from
§5.2. Without it you get a `302` to `papi656.cloudflareaccess.com` instead of a response —
which is itself the check in §6.11.

```bash
. ~/.config/medialab/access.env
AUTH=(-H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
      -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET")

# 6.1 the site is up through the tunnel
curl -sS "${AUTH[@]}" https://medialab.papi656.com/health
# -> {"status":"ok","database":true,"provider":"fake","models":60}

# 6.2 nothing is published on the VPS itself (run from a DIFFERENT machine)
nc -z -w2 <vps-ip> 80    ; echo "80=$?"     # nonzero
nc -z -w2 <vps-ip> 443   ; echo "443=$?"    # nonzero
nc -z -w2 <vps-ip> 4480  ; echo "4480=$?"   # nonzero

# 6.3 the cookie shape: __Host- prefix, Secure, HttpOnly, no Domain
curl -si "${AUTH[@]}" -X POST https://medialab.papi656.com/api/auth/login \
  -H 'Content-Type: application/json' -H 'X-Requested-With: fetch' \
  -d '{"password":"<password>"}' | grep -i '^set-cookie'
# -> set-cookie: __Host-ml_session=...; HttpOnly; Max-Age=604800; Path=/; SameSite=lax; Secure

# 6.4 the API map is not public
curl "${AUTH[@]}" -o /dev/null -w '%{http_code}\n' https://medialab.papi656.com/api/docs       # 404
curl "${AUTH[@]}" -o /dev/null -w '%{http_code}\n' https://medialab.papi656.com/api/openapi.json  # 404

# 6.5 rotating X-Forwarded-For must NOT bypass the limiter (this is D2's whole point)
for i in $(seq 1 7); do curl -s "${AUTH[@]}" -o /dev/null -w '%{http_code} ' \
  -X POST https://medialab.papi656.com/api/auth/login \
  -H 'Content-Type: application/json' -H 'X-Requested-With: fetch' \
  -H "X-Forwarded-For: 10.9.9.$i" -d '{"password":"x"}'; done; echo
# -> 401 401 401 401 401 429 429

# 6.6 the container is not root and can write its volume
docker exec <container> id                                  # uid=10001(app)
docker exec <container> sh -c 'touch /data/probe && ls -ln /data/probe'   # 10001 10001
docker exec <container> ls -ln /data | head                 # medialab.db owned by 10001

# 6.7 the pre-deploy migration actually ran, and the container agreed with it
docker exec <container> alembic current                     # 50a3ad53309a (head)
docker exec <container> alembic heads                       # same revision

# 6.8 the D4 caps are the ones in production, and the 413 path is live
docker exec <container> python -c \
  'from app.config import get_settings as g; s=g(); print(s.max_upload_mb, s.max_reference_bytes, s.storage_watermark_pct)'
# -> 10 41943040 85
curl -s "${AUTH[@]}" -o /dev/null -w '%{http_code}\n' -X POST https://medialab.papi656.com/api/uploads \
  -H "Cookie: __Host-ml_session=<from 6.3>" -H 'X-Requested-With: fetch' \
  -F 'file=@/tmp/eleven-mb.png'                              # -> 413

# 6.9 the backup has run and the repository is not empty
RESTIC_REPOSITORY=... RESTIC_PASSWORD_FILE=... restic snapshots --tag medialab --latest 1
# -> one snapshot, listing medialab.db and the assets directory

# 6.10 security headers are attached by the app, not by the dashboard (D13)
curl -sSI "${AUTH[@]}" https://medialab.papi656.com/health | grep -iE 'strict-transport|content-security|x-content-type|x-frame|referrer|permissions'
# -> all six present; HSTS max-age=31536000; CSP contains frame-ancestors 'none'

# 6.11 Access — not the app — is what stops an anonymous visitor (D14).
#      Deliberately WITHOUT the service token, and from a different machine.
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://medialab.papi656.com/api/auth/me
# -> 302 https://papi656.cloudflareaccess.com/cdn-cgi/access/login/...
#    A 200 here (even {"authenticated":false}) means the Access app is missing, is bound
#    to the wrong hostname, or carries a Bypass policy. That is the whole point of D14.

# 6.12 logout ends the app session and hands the browser to Access
curl -si "${AUTH[@]}" -X POST https://medialab.papi656.com/api/auth/logout \
  -H 'X-Requested-With: fetch' | grep -i '^set-cookie'
# -> both cookie shapes with Max-Age=0. In a browser with ACCESS_ENABLED=1, the SPA then
#    navigates to /cdn-cgi/access/logout; after that, the next load prompts at the edge
#    BEFORE the app's login form appears.
```

`6.10` matters because the header must survive the tunnel: if Cloudflare strips or
rewrites one, the browser console says so on first load, which is cheaper than
discovering it from a clickjacking report.

`6.11` is the one that proves Access is actually in front. Run it last, or from another
machine, because your browser holds a `CF_Authorization` cookie after §5.2 and will get a
`200` for reasons that have nothing to do with the policy.

`6.7` is what proves the pre-deployment command is wired up. If the two differ, the
container would have refused to start (`RUN_MIGRATIONS_ON_START=0`), so a running
container whose `alembic current` is behind head is impossible — which is the point.

`6.5` blocking you out for 15 minutes is expected — it counts your own attempts against
whatever address Cloudflare reports. Wait, or restart the container to clear the in-memory
limiter.

## 7. Flip to the real provider

```bash
# Coolify env: PROVIDER=openrouter, OPENROUTER_API_KEY=sk-or-..., DAILY_BUDGET_USD=<number>
# Redeploy, then:
curl -sS "${AUTH[@]}" -X POST https://medialab.papi656.com/api/auth/login ...   # (as in 6.3)
# generate one cheap image in the UI, confirm the job reaches `succeeded`,
curl -sS "${AUTH[@]}" https://medialab.papi656.com/api/usage?period=day          # cost recorded, not estimated
```

The server refuses to boot with `PROVIDER=openrouter` and no `DAILY_BUDGET_USD`, or with
`FORWARDED_ALLOW_IPS=*`. That is intentional; a failed deploy is cheaper than a wrong one.

## 8. Backups (D9)

All state is one SQLite file plus content-addressed assets on one volume. `cp` on a
live WAL database produces a torn copy, so `scripts/backup.sh` uses SQLite's online
backup API, checks the copy with `PRAGMA integrity_check`, and ships it with the assets
in one restic snapshot. Assets are immutable and content-addressed, so dedupe makes the
daily snapshot cheap after the first.

### 8.1 One-time setup

```bash
# On the host. restic is a single static binary.
sudo apt-get install -y restic sqlite3

# Credentials + repository password (a bearer secret: chmod 600, never commit).
sudo install -d -m 700 /etc/medialab
sudo install -m 600 deploy/medialab-backup.env.example /etc/medialab/backup.env
sudo sh -c 'openssl rand -base64 32 > /etc/medialab/restic-password && chmod 600 /etc/medialab/restic-password'
sudo editor /etc/medialab/backup.env      # B2 bucket, application key, password file

# The scripts the units call. Kept outside /srv/medialab/data so a restore never
# overwrites the code that performs it.
sudo install -d -m 755 /opt/medialab/scripts
sudo install -m 755 scripts/backup.sh scripts/restore.sh /opt/medialab/scripts/

# Initialise the repository once (fails harmlessly if it already exists).
sudo sh -c 'set -a; . /etc/medialab/backup.env; set +a; restic init'

# Prove it works before trusting a timer with it.
sudo /opt/medialab/scripts/backup.sh
sudo systemctl daemon-reload
sudo cp deploy/systemd/medialab-backup*.{service,timer} /etc/systemd/system/
sudo systemctl enable --now medialab-backup.timer medialab-backup-prune.timer
systemctl list-timers 'medialab-*'
```

Retention is **7 daily / 4 weekly / 3 monthly**, applied by `restic forget` on every
run. `prune` (which rewrites pack files and costs object-store transactions) runs
weekly from its own unit, `medialab-backup-prune.service`.

> The restic password is the only thing that can decrypt the repository. Store a copy
> off this VPS (password manager). Losing it loses every backup; there is no reset.

### 8.2 The restore drill — part of the definition of done

A backup that has never been restored is a hypothesis.

```bash
# 1. Restore the latest snapshot into a directory shaped like /data.
sudo /opt/medialab/scripts/restore.sh /srv/medialab/restore-check
# -> restored: integrity=ok, job_rows=…, asset_rows=…, asset_files=…

# 2. Mount it into a scratch container on a spare loopback port. Never over the
#    live volume, never on 4480 (the shared connector dials that port).
docker run --rm -d --name medialab-restore \
  -p 127.0.0.1:8010:8000 \
  -e PROVIDER=fake -e DATA_DIR=/data -e STATIC_DIR=/app/static \
  -e ADMIN_PASSWORD=drill -e RUN_MIGRATIONS_ON_START=0 \
  -v /srv/medialab/restore-check:/data <image>

# 3. Log in, open a job that existed before the backup, and confirm the image bytes
#    render. History without images is not a restore.
open http://127.0.0.1:8010  # or: docker exec medialab-restore ls -ln /data/assets | head

# 4. Compare a known asset against the live volume.
docker exec medialab-restore sh -c 'sha256sum /data/assets/ab/*.png' \
  && docker exec <live-container> sh -c 'sha256sum /data/assets/ab/*.png'

docker rm -f medialab-restore
sudo rm -rf /srv/medialab/restore-check
```

Record the date of the last successful drill here in the repo's decision log. Monthly is
enough for a single-operator service; re-run it after any restic or schema change.

## 9. Still missing before this is a finished deployment

| Decision | State |
| --- | --- |
| D4 — disk/RAM caps | **implemented**; `MAX_UPLOAD_MB`, `MAX_REFERENCE_BYTES`, `STORAGE_WATERMARK_PCT` (`507`) and `--limit-concurrency 8`; run §6.8 against the live container |
| D7 — Alembic migrations | **implemented**; only the failed-migration/redeploy check is unrun, and it needs a VPS (§6.7 proves the happy path) |
| D9 — off-host backup + restore drill | **implemented**; the drill in §8.2 still has to be run on the VPS once the bucket exists |
| D11 — deploy interrupts in-flight jobs | accepted; the job shows `interrupted` and Retry is the path |
| D14 — Cloudflare Access | **app side implemented** (`ACCESS_ENABLED`, logout handoff); the Access app, policy and service token are dashboard steps (§5.2), confirmed by §6.11 |

`docker compose down -v` on the local stack is not a backup.

### 9.1 Adding a migration locally

```bash
cd backend
uv run alembic revision --autogenerate -m "add thing"   # review the generated file
uv run alembic upgrade head                             # what the pre-deploy step runs
uv run alembic check                                    # must print "No new upgrade operations detected"
uv run pytest                                           # test_models_and_migrations_do_not_drift guards this
```

Every migration must be **expand-then-contract**: the pre-deploy step mutates the schema
while the *old* container is still serving, so a rename or a drop in the same deploy that
adds its replacement breaks the running container mid-deploy. Add the column, backfill,
switch the code in a later release, drop the old column last.

## 10. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Cloudflare `1033` / `502` | connector down, or the route's service URL/port wrong | check the Coolify **Cloudflared** resource logs (it is a container, not a host service); confirm `curl http://127.0.0.1:4480/health` answers on the host |
| Every `curl` returns `302` to `cloudflareaccess.com` | expected — Access is in front and no service token was sent | `. ~/.config/medialab/access.env` and use `"${AUTH[@]}"` (§6) |
| A public URL answers `200` with `{"authenticated":false}` instead of `302` | the Access app is missing, bound to the wrong hostname, or has a `Bypass` policy | fix the app in Zero Trust → Access (§5.2); this is the D14 failure mode, not a nuisance |
| UI shows "Signed out at the network edge" / requests fail with no server log line | the Access session expired mid-session; the edge's cross-origin `302` is unreadable to `fetch` | reload the page — that is the only way to renew it; the app deliberately does not fake a recovery |
| Coolify marks a healthy container unhealthy | the health check goes to the public hostname, where Access answers `302` | point it at the image's own `HEALTHCHECK` (`127.0.0.1:8000/health`), not the domain |
| "Log out" returns to a login form, or to the app, without prompting | `ACCESS_ENABLED=0` while an Access app exists, so the SPA never calls `/cdn-cgi/access/logout` | set `ACCESS_ENABLED=1` (§4) and redeploy |
| `curl` 301 → same URL | a Coolify domain / Traefik router still exists for the app | remove the Coolify domain; the tunnel is the only ingress |
| Login "works", reload says `authenticated:false` | `COOKIE_SECURE=false` (cookie not `Secure`, dropped or reused across schemes) | set `COOKIE_SECURE=true`; it must match how the browser sees the site |
| All visitors look like one client | `FORWARDED_ALLOW_IPS` is the old value or loopback | re-read the gateway (§4) and redeploy |
| `docker exec <c> id` says `uid=0` | Coolify overrode `USER` | the no-root fork in D6; either fix Coolify's setting or accept a root-then-drop entrypoint |
| `Permission denied` writing `/data` | bind mount not chowned to 10001 | `sudo chown -R 10001:10001 /srv/medialab/data` |
| Container exits 1: `database schema is not at head` | `RUN_MIGRATIONS_ON_START=0` and the pre-deployment command did not run or failed | fix the Pre-deployment Command (`alembic upgrade head`), redeploy; the container is deliberately refusing rather than serving a schema it does not know |
| `413` on upload | file over `MAX_UPLOAD_MB` (10) | expected; shrink the reference |
| `422` with `limit_bytes` on a generation | this job's references total more than `MAX_REFERENCE_BYTES` (40 MiB) | use fewer/smaller references; the cap bounds the base64 (+33%) memory a single call can hold |
| `507` on upload/generate | the volume is at `STORAGE_WATERMARK_PCT` (85%) | delete generations or wait for GC; check with `df -h /srv/medialab/data`. Do not raise the watermark to "fix" it — the last 15% is the WAL/GC headroom |
| UI blank, console full of CSP errors | a resource is loaded from another origin (font/CDN/analytics) | either self-host it or add its origin to the CSP in `main.py` — do not remove `script-src 'self'` |
| `medialab-backup.service` fails | restic credentials, network, or the repository was never `init`-ed | `journalctl -u medialab-backup -n 50`; test by hand with `sudo /opt/medialab/scripts/backup.sh` |

## 11. Adding a second service later

1. Pick the next unused loopback port in the map (§3, currently `4481`).
2. Publish the new app as `127.0.0.1:4481:<port>` in Coolify, no domain.
3. Add one route to the **shared** tunnel: Networking → Tunnels → Routes → Add route →
   Published application → `something.papi656.com` → `http://127.0.0.1:4481`.
4. **Create an Access app for the new hostname** (§5.2) with its own policy, *before*
   step 3 saves. The step is not optional: the tunnel has no per-hostname auth, so a routed
   hostname with no Access app is open to the internet until one is added.

One connector, one tunnel, N hostnames. The tunnel token is a bearer secret for every
hostname on it — it lives in the Coolify Cloudflared resource's env vars, never in the
repo. The same is true of an Access service token, scoped to its hostname's policy.
