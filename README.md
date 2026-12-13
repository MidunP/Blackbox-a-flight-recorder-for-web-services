# Blackbox

A flight recorder for web services. Blackbox checks monitored HTTP/HTTPS endpoints on a schedule, opens an incident after three consecutive failures, correlates deploys sent via signed webhooks within the preceding 30 minutes, and lets you replay the sequence.

[Walkthrough](#product-walkthrough) · [Setup](#setup) · [Run the demo](#run-and-demo-steps) · [Tests](#tests-and-checks) · [Code0 reviews](docs/CODE0.md)

## Problem

When a service goes down, monitoring tools show that checks failed while deploy history sits elsewhere. Matching timestamps by hand slows down investigation. Blackbox stores checks, state transitions, incidents, and signed deploy events in one place so you can see what failed, since when, what changed just before it, and scrub through the timeline.

## Features

- Scheduled HTTP/HTTPS checks with SSRF and DNS-rebinding protection (pinned IP lookup, no redirect following, bounded wall-clock timeouts)
- State machine (`unknown -> healthy -> failing -> down -> healthy`) backed by MongoDB with a partial unique index preventing duplicate open incidents
- Filter by health, service name or URL and jump from an outage to its replay. Export an incident summary as JSON.
- Live dashboard updates over Server-Sent Events (`/api/events`) with automatic reconnect refetch and pointer-safe row order
- Signed deploy webhook (`POST /api/deploys`) verified with constant-time HMAC-SHA256 over the raw request body
- Suspect deploy matching within `[startedAt - 30 min, startedAt]` computed on read so late webhooks still count
- Interactive incident replay (`buildFrame(events, time)`) with play/pause, speed toggles, keyboard stepping, synchronised SVG latency chart, and event list

## Product walkthrough

Two services are monitored every 10 seconds. The screenshots use an isolated database with an hour of simulated healthy checks. The deployment, HTTP 500 responses, incident and recovery came from running the demo against the local app. The ports were assigned at startup.

### 1. Configure the check

The preview shows what will count as a failure. Checkout API should return HTTP 200 within three seconds.

<details>
<summary>View the registration form and healthy dashboard</summary>

![Checkout API registration with a ten-second interval and monitoring preview](docs/screenshots/setup-light.png)

![Both monitored services passing their checks before the deployment](docs/screenshots/healthy-light.png)

</details>

### 2. Watch a failure become an incident

The demo sends a signed deployment event and makes Checkout API return HTTP 500. The first failed check changes its status to **Failing**. Blackbox API stays healthy.

![One failing service and one healthy service before the incident threshold](docs/screenshots/failing-light.png)

The third consecutive failure opens an incident. Blackbox records when the first check failed and when the incident was detected. In this run those timestamps were 20 seconds apart.

![Checkout API down with an ongoing HTTP 500 incident and a link to inspect it](docs/screenshots/outage-light.png)

### 3. Investigate the timeline

Choose **Inspect incident**. Jump between **Suspect deploy**, **First failure** and **Detected** to compare their timestamps. The deployment marker gives the developer a change to investigate. Timing alone cannot establish the cause.

![Open incident with replay controls, the suspect commit and the event log](docs/screenshots/replay-live-light.png)

### 4. Confirm recovery

After the demo endpoint is restored, Blackbox waits for two consecutive successful checks. The incident closed after 40 seconds in this run. Its timeline remains available for replay and JSON export.

![Resolved incident showing the recovery milestone and the retained deployment](docs/screenshots/resolved-light.png)

<details>
<summary>Inspect service analytics and mobile layouts</summary>

The service page shows the effect of the outage on uptime and latency. Failed checks appear as gaps in the latency series.

![Checkout API after recovery with its one-hour chart and resolved incident](docs/screenshots/analytics-light.png)

At 390 pixels wide, the overview and service pages show the recovered state alongside the incident history.

<img src="docs/screenshots/mobile-dashboard-light.png" alt="Mobile dashboard with two healthy services" width="310">
<img src="docs/screenshots/mobile-service-light.png" alt="Mobile service analytics and resolved HTTP 500 incident" width="310">

</details>

## Stack

- **Runtime & API**: Node.js, Express 5, Mongoose, Zod
- **Frontend**: React 19, Vite, React Router, CSS Modules with light/dark design tokens, hand-written SVG charts
- **Tests**: Vitest, Supertest, `mongodb-memory-server`

## Architecture

```mermaid
flowchart LR
    UI[React dashboard] -->|REST| API[Express API]
    CI[Demo script or CI] -->|Signed webhook| API
    API <-->|Read and write| DB[(MongoDB)]
    Worker[Scheduler] -->|HTTP checks| Target[Monitored service]
    Worker -->|Checks and incidents| DB
    Worker --> Bus[Event bus]
    API --> Bus
    Bus -->|Server-sent events| UI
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
npm ci
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env` for the copy step.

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

1. Click **Add service**, enter `http://127.0.0.1:4000/health` with a `10` s interval and `3` second timeout, and enter your `ADMIN_KEY` (stored only in browser `sessionStorage`).
2. Wait one check cycle (`10` s) to see the service turn **Healthy**.
3. Run the simulated bad deploy script:

```bash
npm run demo:bad-deploy
```

4. Wait three check intervals (~30 s) for Blackbox to open an incident, show the simulated deploy as the **Suspect deploy**, and populate the **Replay** scrubber.
5. Heal the demo target and wait two check intervals (~20 s) to watch the incident resolve:

```bash
curl -X POST http://127.0.0.1:4000/heal
```

In Windows PowerShell, the equivalent recovery command is `Invoke-RestMethod -Method Post -Uri http://127.0.0.1:4000/heal`.

## Tests and checks

```bash
npm test
npm run lint
npm run format:check
npm run build
```

The local suite passed 66 server tests and 21 client tests. Five separate Chrome workflows covered validation, saving edits, filtering, outage recovery and deletion. These browser checks ran manually through Selenium and are outside `npm test`. The first run may download a MongoDB binary.

<details>
<summary>View the Vitest results from the walkthrough run</summary>

Selected lines from the actual test output, formatted for readability with local directory paths removed.

![Vitest output showing 66 server and 21 client tests passing](docs/screenshots/tests-light.png)

</details>

See the [engineering review](docs/ENGINEERING_REVIEW.md) for test results and release gates.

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

I used the Code0 VS Code extension to review three parts of Blackbox. Codex also helped with implementation and verification.

| Code0 review          | Verification and outcome                                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dashboard performance | Code0 suggested a combined history limit. The query already uses one aggregation. Keeping separate limits prevents frequent checks from crowding out deployments.                          |
| Live updates          | Code0 flagged stale data after a disconnect. Tracing the reconnect callback confirmed that the dashboard reloads its snapshot. The timing of overlapping updates deserves a separate test. |
| Startup and logging   | Code0 recommended schema validation and structured logging. Both already exist. Request identifiers remain a useful follow-up.                                                             |

The [Code0 review log](docs/CODE0.md) includes implementation references, decisions and test commands. The [build log](docs/BUILD_LOG.md) covers earlier work.

## What I'd do differently

- Extract the scheduler into a dedicated worker process with lease-based locking and move `eventBus.js` onto Redis pub/sub so the API can run more than one instance.
- Add automated browser end-to-end tests into `npm test` instead of running browser checks separately.

## Author and contact

Built by **MidunP** — [midbxy70@gmail.com](mailto:midbxy70@gmail.com) · [GitHub repository](https://github.com/MidunP/Blackbox-a-flight-recorder-for-web-services).

## Serve the built dashboard

From the repository root, run npm ci and npm run build. Configure MONGODB_URI, ADMIN_KEY and DEPLOY_WEBHOOK_SECRET with real values and set ALLOW_PRIVATE_TARGETS=false. Run npm start to serve the dashboard and API on one port in production mode. Use an always-on process and a TLS proxy with access control and streaming enabled for server-sent events. Read endpoints expose monitoring data.

Open an incident to jump to recorded milestones or export a JSON summary. A nearby deployment is a correlation only. Check the retention indicator before interpreting counts.
