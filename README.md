# mediaLab

A private image generation service. The browser talks only to this server; the server
talks to [OpenRouter](https://openrouter.ai). No API key ever reaches the client.

Image generation now, with a data model built so video and audio are additive rather
than a migration.

**Spec:** `docs/superpowers/specs/2026-10-25-medialab-image-v1-design.md`

---

## What it does

- **Text → image** across 60 OpenRouter image models.
- **Reference images** (img2img / editing / style refs) wherever the chosen model
  supports them — per-model caps from 0 to 20. This is a capability, not a mode:
  the upload control appears only for models that accept references.
- **Async jobs.** `POST` returns a job id; the UI polls. Video will reuse the same path.
- **History** with soft delete, 5-second Undo, and a background GC that reclaims disk.
- **Per-job cost** recorded from the provider's own `usage`, plus a mandatory daily cap
  for real deployments.
- **Bounded by construction:** 10 MB per upload, 40 MiB of references per generation, and
  new work is refused with `507` once the data volume is 85% full. "Delete a few
  generations" is the recovery, not "the VPS is out of disk".
- **Backed up off-host** daily (SQLite online backup + content-addressed assets in one
  restic snapshot) with a restore script that refuses to overwrite a live volume.

## Quick start (no API key, no cost)

```bash
cd backend
cp .env.example .env        # PROVIDER=fake, ADMIN_PASSWORD=medialab
uv sync
uv run uvicorn app.main:create_app --factory --port 8000 --workers 1
```

```bash
cd frontend
npm install
npm run dev                 # http://localhost:5173, proxies /api to :8000
```

Log in with `medialab`. The fake provider produces real images (deterministic
gradients derived from the prompt) after ~50 ms, so the full UI is usable offline.

## Going live

```bash
# in backend/.env
PROVIDER=openrouter
OPENROUTER_API_KEY=sk-or-...
ADMIN_PASSWORD_HASH=...     # uv run python -m app.hashpw
SESSION_SECRET=...          # python -c "import secrets;print(secrets.token_urlsafe(48))"
DAILY_BUDGET_USD=5          # mandatory with PROVIDER=openrouter (D5)
FORWARDED_ALLOW_IPS=127.0.0.1   # behind a proxy: the one peer to trust, never '*'
COOKIE_SECURE=              # empty = derive from PROVIDER (Secure + __Host- when live)
```

With `PROVIDER=openrouter` the server refuses to boot if `SESSION_SECRET` is still the
value in this repo, is shorter than 32 bytes, if no password and no API key are set, if
`DAILY_BUDGET_USD` is unset, or if `FORWARDED_ALLOW_IPS` contains `*`. Those are startup
errors, not first-request errors.

## Deploy (Cloudflare Tunnel → Coolify)

Single container, single volume, one ingress. `Dockerfile` builds the SPA with Node and
serves it from FastAPI, so there is no CORS and no nginx. The container is reached only
through the **server-wide shared Cloudflare Tunnel**: **no inbound port on the VPS, no
Let's Encrypt, no Traefik router for this app, and no connector in this repo.**

Run `docs/vps-runbook.md` in order, or `deploy/README.md` for the tunnel route. The short
version:

1. Add **one route** to the already-running shared tunnel: `medialab.papi656.com` →
   `http://127.0.0.1:4480`. No connector is installed or started from this repo, and
   there is no `config.yml` to copy — the ingress table is dashboard-managed.
2. In Coolify: Dockerfile build pack, *Ports Mappings* `127.0.0.1:4480:8000`, **no
domain**, bind mount `/srv/medialab/data:/data` pre-chowned to `10001:10001`, and
*Pre-deployment Command* `alembic upgrade head` — the schema is migrated against the new
image while the old container keeps serving, so a failing migration aborts the deploy
instead of causing an outage. Host port `4480` is this app's allocation; `8000` is
Coolify's own dashboard on the VPS and must not be reused.
3. Env vars from `backend/.env.example`, set in the Coolify UI — not a committed `.env`.
   `FORWARDED_ALLOW_IPS` must be the Docker gateway in front of the container (never `*`),
   `RUN_MIGRATIONS_ON_START=0` because the pre-deployment step migrates, and
   `DAILY_BUDGET_USD` is mandatory once `PROVIDER=openrouter`.
   `ACCESS_ENABLED=1` once the hostname has a Cloudflare Access app in front of it, so
   "Log out" ends that session too (runbook §5.2).
4. Put **Cloudflare Access** in front of the hostname (runbook §5.2): MFA and instant
   revocation at the edge, with the app's own password kept behind it — the app's port is
   on loopback, where the edge never reaches. Two dashboard settings fail quietly, so set
   them deliberately: the Access **session duration to 1 week** (the 24 h default
   silently caps `SESSION_DAYS=7`), and **Coolify's health check off the public
   hostname** (Access answers `302`, so a healthy container would be restarted in a loop).
5. Verify with runbook §6 — especially the rotating-`X-Forwarded-For` check, which is the
   one that proves the login limiter is not bypassable, and §6.11, which proves Access is
   actually in front (`302` without a service token, not `200`).
6. Install the backup (`scripts/backup.sh` + `deploy/systemd/medialab-backup.{service,timer}`)
   and run the restore drill in runbook §8.2. A backup that has never been restored is a
   hypothesis, and `/data` is one SQLite file plus one directory.

`--workers 1` is not a mistake — see *Constraints*. Deploys interrupt in-flight jobs;
that is accepted, and Retry is the recovery path.

**Read `docs/vps-deployment-decisions.md` before the first deploy.** It records the ingress,
proxy-trust, cookie, disk-cap, migration and backup decisions, and what is still open
(the Docker gateway address, the backup bucket, and the budget number).

## Updating the model catalogue

`backend/app/data/models.json` is a committed snapshot; the server never fetches it at
runtime, so tests are deterministic and a model-list change is a reviewable diff.

```bash
cd backend
uv run python -m scripts.gen_capabilities   # rewrites app/data/models.json
git diff app/data/models.json
```

## Tests

```bash
cd backend && uv run pytest                  # 125 tests, no network
cd backend && uv run pytest -m live          # one real, cheap OpenRouter call
cd backend && uv run ruff check && uv run ruff format --check
```

```bash
cd frontend && npm test            # component wiring + keyboard, no browser, no network
```

CI runs the same three plus `alembic check`, a frontend typecheck/lint/test/build, and a Docker
build that boots the image and asserts `/health`, `/api/docs` → `404`, uid `10001` and a
writable `/data` (`.github/workflows/ci.yml`).

Tests use a fake provider that **records the exact payload it would have sent to
OpenRouter**, so mapping coverage is real without spending money. Live tests are
deselected by default by `-m 'not live and not e2e'` in `pyproject.toml`; the e2e
suite needs a built frontend and a real Chrome (§`backend/tests/e2e`).

## Constraints (deliberate)

- **One worker.** Jobs run in-process; a second worker would strand them. On restart,
  unfinished jobs are marked `interrupted` rather than hanging. The fix, when needed,
  is a worker process reading the `media_jobs` table — not Celery.
- **Files are content-addressed and shared.** Two jobs producing identical bytes point
  at one file, so deletion is reference-counted by SHA-256. GC deletes rows before
  files, and never unlinks a file another job still references.
- **A reference image belongs to the job that last used it.** Uploads start unowned and
  the GC sweeps unowned ones after 24 h, so creating a job links its references to it.
  A retry that finds a reference gone fails loudly instead of quietly generating from
  the prompt alone.
- **Provider URLs expire**, so output is always downloaded server-side.
- **Providers may return fewer images than `n`**; both numbers are stored and shown.
- **Deleted jobs linger for 7 days** (`SOFT_DELETE_RETENTION_DAYS`) so Undo is real.
- **The schema is migrations, not `create_all`.** Alembic, one revision, and tests that
  fail if the models drift from it. Migrations must be expand-then-contract: the
  pre-deploy step changes the schema while the previous container is still serving.
- **Caps are enforced where the bytes are.** `MAX_UPLOAD_MB` at the upload, the 40 MiB
  reference total at dispatch (so `retry` is covered too), and the 85% volume watermark
  before reading a body or creating a job. `RETRY` is a new job and passes every guard a
  new request does — including the daily budget.

## Layout

```
backend/
  app/
    main.py            app factory, SPA mount, CSRF guard, lifespan
    config.py          settings + the startup refusals (secret, budget, proxy trust, D4 caps)
    limits.py          disk watermark (507) and the reference-bytes body
    capabilities.py    catalogue loading + per-model request validation
    jobs.py            in-process runner, status transitions, spend
    gc.py              reference-counted retention sweep
    providers/         base protocol, openrouter adapter, fake
    routers/           auth, models, generations, assets, usage, health
    data/models.json   committed capability catalogue
  alembic.ini          migration config (no URL: DATA_DIR owns it)
  migrations/          one revision, "initial schema"; `alembic upgrade head` is the pre-deploy step
  scripts/gen_capabilities.py
scripts/
  backup.sh            SQLite online backup + restic snapshot (systemd timer)
  restore.sh           restore a snapshot into a /data-shaped dir; refuses a live volume
deploy/
  README.md                    shared-tunnel route, loopback port map, verification
  systemd/medialab-backup*     daily backup + weekly prune
  medialab-backup.env.example  restic/B2 credentials template
frontend/src/
  features/generate/   capability-driven form and result panel
  routes/              Login, Generate, History
```
