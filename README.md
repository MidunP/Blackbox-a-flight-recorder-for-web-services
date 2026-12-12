# Blackbox

A flight recorder for web services. Blackbox checks monitored HTTP/HTTPS endpoints on a schedule, opens an incident after three consecutive failures, correlates deploys sent via signed webhooks within the preceding 30 minutes, and lets you replay the sequence.

## Problem

When a service goes down, monitoring tools show that checks failed while deploy history sits elsewhere. Matching timestamps by hand slows down investigation. Blackbox stores checks, state transitions, incidents, and signed deploy events in one place so you can see what failed, since when, what changed just before it, and scrub through the timeline.

## Features

- Scheduled HTTP/HTTPS checks with SSRF and DNS-rebinding protection (pinned IP lookup, no redirect following, bounded wall-clock timeouts)
- State machine (`unknown -> healthy -> failing -> down -> healthy`) backed by MongoDB with a partial unique index preventing duplicate open incidents
- Live dashboard updates over Server-Sent Events (`/api/events`) with automatic reconnect refetch and pointer-safe row order
- Signed deploy webhook (`POST /api/deploys`) verified with constant-time HMAC-SHA256 over the raw request body
- Suspect deploy matching within `[startedAt - 30 min, startedAt]` computed on read so late webhooks still count
- Interactive incident replay (`buildFrame(events, time)`) with play/pause, speed toggles, keyboard stepping, synchronised SVG latency chart, and event list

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
2. Wait one check cycle to see the service turn **Healthy**.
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

## Documentation

- [docs/API.md](docs/API.md) — Endpoint shapes, auth, and error format
- [docs/DECISIONS.md](docs/DECISIONS.md) — Architectural decisions and trade-offs
- [docs/LIMITATIONS.md](docs/LIMITATIONS.md) — Known constraints and scope boundaries
- [docs/BUILD_LOG.md](docs/BUILD_LOG.md) — Dated development log
- [docs/CODE0.md](docs/CODE0.md) — Code0 task log

## What I'd do differently

- Extract the scheduler into a dedicated worker process with lease-based locking and move `eventBus.js` onto Redis pub/sub so the API can run more than one instance.
- Add automated browser end-to-end tests into `npm test` instead of running headless CDP checks ad hoc per phase.
