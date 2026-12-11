# Deploying mediaLab (shared Cloudflare Tunnel + Coolify)

**Hostname:** `medialab.papi656.com`
**Server:** Coolify on `51.79.53.164`, where Traefik owns public ports 80/443.

mediaLab does **not** own a tunnel or a connector. It publishes its container on the
host's loopback only and is reached through the **single, server-wide Cloudflare Tunnel**
that already serves this box. Deploying mediaLab means **adding one route** to that
tunnel and pointing it at this app's loopback port:

```
visitor ──TLS──▶ Cloudflare edge ──▶ Access policy (D14) ──▶ shared cloudflared (host)
                                                                    │ http://127.0.0.1:4480
                                                                    ▼
                                                            docker NAT (peer = bridge gateway)
                                                                    ▼
                                                           mediaLab (uid 10001, /data bind mount)
```

Nothing listens on the VPS's public 80/443 for this app. There is no Traefik domain and
no Let's Encrypt certificate: the shared tunnel is the ingress and it has no inbound port.

## One tunnel, one connector, N apps

One tunnel for the whole server and **one** connector on it — otherwise Cloudflare treats
the connectors as interchangeable replicas and you get random `502`s. The connector is a
separate Coolify resource (stock **Cloudflared** template, `network_mode: host`,
`TUNNEL_TOKEN` secret), not part of this repo. It is dashboard-managed, so **there is no
`config.yml` in this repo any more** — the ingress table lives in the Cloudflare
dashboard, and this app's entry is one route there.

Do not install `cloudflared` on the host and do not add a `cloudflared` service to
`docker-compose.yml`. That was the old locally-managed shape; a second connector is the
failure this design exists to avoid.

## The loopback port map

Each app gets its own host loopback port and its own route. That is what keeps two apps
on one tunnel from colliding.

| App (hostname) | Loopback port | Repo |
| --- | --- | --- |
| fisheries (`machli.papi656.com`) | `127.0.0.1:4478` | fisheries |
| knowledgeBase | `127.0.0.1:4479` | knowledgeBase |
| mediaLab (`medialab.papi656.com`) | `127.0.0.1:4480` | this repo |

**Do not use `8000` as the host port.** `8000` is Coolify's own dashboard on this box;
binding loopback `8000` collides with it. The container still listens on `8000`
*internally* — only the published host side is `4480`. Override with `MEDIALAB_PORT` only
if the map above changes.

**Do not add a Coolify domain** for this app. A domain creates a Traefik router keyed on
`Host`, which is the classic bypass: `curl -H 'Host: medialab.papi656.com'
https://51.79.53.164/` would then answer from Traefik, behind Access rather than through
it. With no domain and a loopback-only publish, the public interface has nothing to
answer with.

## Add this app's route

Networking → Tunnels → the shared tunnel → Routes → **Add route → Published application**.
(This UI has no "Public Hostname" tab any more; a public hostname is one kind of route.)

| Field | Value |
| --- | --- |
| Subdomain | `medialab` |
| Domain | `papi656.com` |
| Path | *(empty)* |
| Service type | `HTTP` |
| URL | `http://127.0.0.1:4480` |

`HTTP`, not `HTTPS`: TLS stops at the Cloudflare edge and FastAPI listens on plain
`:8000` inside the container. Saving the route creates a DNS record of type **Tunnel**
(a proxied `CNAME` to `<tunnel-id>.cfargotunnel.com`). If a same-named **A record** to
`51.79.53.164` already exists, delete it first — an A record sends traffic to Traefik,
which has no router for this hostname and answers `503`/`404`.

## Coolify settings for the app

| Setting | Value | Why |
| --- | --- | --- |
| Build pack | Dockerfile | `docs/vps-runbook.md` §4; compose is local-dev only |
| Ports Mappings | `127.0.0.1:4480:8000` | the shared connector dials loopback; the internet cannot reach it |
| Domains | **none** | a domain re-creates a Traefik router and the bypass above |
| Persistent Storage | bind `/srv/medialab/data` → `/data`, pre-chowned `10001:10001` | survives redeploys |
| Pre-deployment Command | `alembic upgrade head` | migrate the new image while the old container still serves (D7) |
| Health check | the image's own `HEALTHCHECK` (`127.0.0.1:8000/health` inside the container) | **never the public hostname** — Access answers `302` and Coolify would restart a healthy container in a loop |

`FORWARDED_ALLOW_IPS` must still be the Docker **bridge gateway** (not `127.0.0.1`, not
`*`): the shared connector is a host process, so its connection is NATed by Docker
(runbook §4, D2).

## Access

Cloudflare Zero Trust → Access → Applications → Add → Self-hosted, **once per hostname**:

| Field | Value |
| --- | --- |
| Application name | `mediaLab` |
| Application domain | `medialab.papi656.com`, path empty — SPA *and* API |
| Session duration | **1 week** (the 24 h default silently caps `SESSION_DAYS=7`) |
| Policy | `Allow` · Include · `Emails` → your address |

Add a `Service Auth` policy with a service token if you want the runbook's authenticated
`curl`s and an uptime monitor. An app's route with **no** Access application is public the
moment it saves — create the Access app in the same sitting as the route.

Set `ACCESS_ENABLED=1` for this app once the Access app exists, so "Log out" also ends the
edge session (D14).

## Verify

```bash
# 1. unauthenticated must be 302 to the Access login, not 200
curl -sS -o /dev/null -w '%{http_code}\n' https://medialab.papi656.com/

# 2. by public IP + Host must be 503/404 — the container is loopback-only
curl -k -sS -o /dev/null -w '%{http_code}\n' -H 'Host: medialab.papi656.com' https://51.79.53.164/

# 3. through the tunnel with a service token must be 200 {"status":"ok",...}
#    This is the only check that proves the route exists and points at 4480.
. ~/.config/medialab/access.env
curl -sS -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
     -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \
     https://medialab.papi656.com/health
```

Checks 1 and 2 pass even when the route is missing or points at the wrong service —
unauthenticated traffic is `302` either way. Check 3 is the one that catches a bad
route, a dead connector or a wrong loopback port.

## Redeploys

Push to the repo, or Redeploy in Coolify. Nothing about the tunnel changes on a redeploy:
the connector is a separate resource and the route is a dashboard entry. A redeploy
interrupts in-flight jobs (`--workers 1`); Retry is the recovery.
