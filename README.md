# Blackbox

A flight recorder for web services. Blackbox checks monitored HTTP/HTTPS endpoints on a schedule, opens an incident after three consecutive failures, correlates deploys sent via signed webhooks within the preceding 30 minutes, and lets you replay the sequence.

![Blackbox Overview showing an active outage and healthy service](docs/screenshots/overview.png)

## Problem

When a service goes down, monitoring tools show that checks failed while deploy history sits elsewhere. Matching timestamps by hand slows down investigation. Blackbox stores checks, state transitions, incidents, and signed deploy events in one place so you can see what failed, since when, what changed just before it, and scrub through the timeline.

## Features

- Scheduled HTTP/HTTPS checks with SSRF and DNS-rebinding protection (pinned IP lookup, no redirect following, bounded wall-clock timeouts)
- State machine (`unknown -> healthy -> failing -> down -> healthy`) backed by MongoDB with a partial unique index preventing duplicate open incidents
- Live dashboard updates over Server-Sent Events (`/api/events`) with automatic reconnect refetch and pointer-safe row order
- Signed deploy webhook (`POST /api/deploys`) verified with constant-time HMAC-SHA256 over the raw request body
- Suspect deploy matching within `[startedAt - 30 min, startedAt]` computed on read so late webhooks still count
- Interactive incident replay (`buildFrame(events, time)`) with play/pause, speed toggles, keyboard stepping, synchronised SVG latency chart, and event list

![Incident page with suspect deploy and synchronised replay scrubber](docs/screenshots/incident-replay.png)

## Stack

- **Runtime & API**: Node.js, Express 5, Mongoose, Zod
- **Frontend**: React 19, Vite, React Router, CSS Modules with light/dark design tokens, hand-written SVG charts
- **Tests**: Vitest, Supertest, `mongodb-memory-server`

## Architecture

```text
React (Vite) ──REST + Server-Sent Events──► Express API ──► MongoDB
                                              ▲    │
CI / demo target ──signed deploy webhook──────┘    └──► Scheduler ──► monitored URLs
```

- One Node process runs both the Express API and the 1-second check scheduler (`server/src/index.js`).
- Pure domain rules live in `server/src/domain/` (`incidentState.js`, `suspectDeploys.js`) and `client/src/features/replay/buildFrame.js` with no database or network dependencies.

![Service latency chart with deploy marker and check gaps](docs/screenshots/service.png)

## Setup

### Prerequisites

- Node.js 22+ (`npm` 10+)
- A reachable MongoDB instance (local `mongod`, Docker `mongo:7`, or MongoDB Atlas)

### Install and configure

```bash
git clone https://github.com/MidunP/Blackbox-a-flight-recorder-for-web-services.git
cd Blackbox-a-flight-recorder-for-web-services
npm install
cp .env.example .env
```

Edit `.env` to set `MONGODB_URI`, `ADMIN_KEY`, and `DEPLOY_WEBHOOK_SECRET`. For local demos against `demo-target` on `127.0.0.1`, set `ALLOW_PRIVATE_TARGETS=true` in `.env` (leave `false` in production).

### Environment variables

| Variable                | Purpose                                                              | Default / example                    |
| ----------------------- | -------------------------------------------------------------------- | ------------------------------------ |
| `NODE_ENV`              | Runtime mode (`development`, `test`, `production`)                   | `development`                        |
| `PORT`                  | API HTTP port                                                        | `3001`                               |
| `MONGODB_URI`           | MongoDB connection string (required in production)                   | `mongodb://127.0.0.1:27017/blackbox` |
| `ADMIN_KEY`             | Shared key required in `x-admin-key` for service writes              | `change-this-admin-key`              |
| `DEPLOY_WEBHOOK_SECRET` | HMAC-SHA256 secret for `POST /api/deploys`                           | `change-this-deploy-secret`          |
| `ALLOW_PRIVATE_TARGETS` | Permits loopback/private check targets (`true` for local demos only) | `false`                              |
| `CLIENT_ORIGIN`         | Frontend origin                                                      | `http://localhost:5173`              |

## Run and demo steps

Start the API, the demo target, and the Vite client in separate terminals:

```bash
npm run dev:server
npm run dev:demo
npm run dev:client
```

Open `http://localhost:5173`.

1. Click **Add service**, enter `http://127.0.0.1:4000/health` with a `10` s interval and `500` ms timeout, and enter your `ADMIN_KEY` (stored only in browser `sessionStorage`).
2. Wait one check cycle (`10` s) to see the service turn **Healthy** (measured `4` ms on localhost).
3. Run the simulated bad deploy script:

```bash
npm run demo:bad-deploy
```

4. Wait three check intervals (~30 s) for Blackbox to open an incident, show the simulated deploy as the **Suspect deploy**, and populate the **Replay** scrubber.
5. Heal the demo target and wait two check intervals (~20 s) to watch the incident resolve:

```bash
curl -X POST http://127.0.0.1:4000/heal
```

## Tests and checks

```bash
npm test
npm run lint
npm run format:check
npm run build
```

Measured test suite totals in this repository: **56 server tests (12 files)** and **9 client tests (4 files)** passing against `mongodb-memory-server` and live local HTTP targets. Fresh clone from GitHub through `npm install`, all checks, build, and live server/demo/client startup measured **416 s (~7 min)** end-to-end on Windows.

## Design decisions

- **Server-Sent Events over WebSockets**: Data only flows server-to-client, so SSE works over plain HTTP with native `EventSource` reconnects plus a client-side REST refetch on reconnect.
- **Database-backed streaks and partial unique index**: `failStreak`, `successStreak`, `failureStart`, and `failureFirstError` live on `Service` documents, and a partial unique index (`{ serviceId: 1 }` where `status: 'open'`) guarantees at most one open incident per service even across crashes or restarts.
- **SSRF IP pinning**: Hostnames resolve once and every IP is checked against private/loopback/link-local/CGNAT/IPv4-mapped ranges; the socket connects via a custom `lookup` pinned to that validated IP with redirects disabled.
- **Raw-body HMAC verification**: `/api/deploys` reads raw bytes with `express.raw` ahead of `express.json()` so signatures verify against exact wire bytes before JSON parsing.
- **Pure client replay (`buildFrame`)**: State transitions during incident scrubbing are computed deterministically from stored check, deploy, and incident events.

Full decision records live in [docs/DECISIONS.md](docs/DECISIONS.md) and endpoint details in [docs/API.md](docs/API.md).

## Known limitations

- **Single server process**: Checks stop when the Node process stops; hosts that sleep will miss scheduled checks.
- **In-process SSE fanout**: Scaling beyond one API instance requires external pub/sub and distributed scheduler locking.
- **Single admin key**: Write routes use one shared `ADMIN_KEY` in `sessionStorage` rather than multi-user accounts.
- **Single check origin**: Network issues from the host running Blackbox look like service outages.
- **Time-based suspect selection**: Suspects are matched by timestamp window (`[startedAt - 30 min, startedAt]`), which shows temporal correlation, not root cause.
- **30-day check TTL**: Check records expire after 30 days, so older incidents retain deploy and incident events without raw latency samples.

Full list in [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## AI development experience

Development prompts, verification steps, and fixes discovered while testing are recorded in [docs/BUILD_LOG.md](docs/BUILD_LOG.md). The planned Code0 verification tasks are tracked in [docs/CODE0.md](docs/CODE0.md).

## What I'd do differently

- Extract the scheduler into a dedicated worker process with lease-based locking and move `eventBus.js` onto Redis pub/sub so the API can run more than one instance.
- Add automated browser end-to-end tests into `npm test` instead of running headless CDP checks ad hoc per phase.

## Author and contact

Built by **MidunP** — [midbxy70@gmail.com](mailto:midbxy70@gmail.com) · [GitHub repository](https://github.com/MidunP/Blackbox-a-flight-recorder-for-web-services).
