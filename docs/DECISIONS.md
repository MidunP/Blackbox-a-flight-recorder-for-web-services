# Architecture and design decisions

## Language: JavaScript (ESM) with JSDoc

- **Choice**: Native ES modules in JavaScript with JSDoc annotations on exported functions and Zod runtime validation at boundaries.
- **Alternative**: TypeScript compiled via `tsc` or run via `tsx`.
- **Reason**: `Plan.txt` recommends JavaScript with JSDoc unless TypeScript can be walked through comfortably in interviews, and forbids single-use interfaces/wrappers. Native ESM runs directly on Node without build artifacts, keeps stack traces exact, and pairs JSDoc types with runtime Zod validation at every HTTP and environment boundary.

## Monorepo tooling: npm workspaces

- **Choice**: Root `package.json` using npm workspaces (`server`, `client`, and `demo-target` once created) with shared ESLint and Prettier at root.
- **Alternative**: Separate unlinked `package.json` installs in each folder.
- **Reason**: A single `npm install` at root installs all dependencies, enforces consistent lint and formatting across server and client, and keeps fresh-clone setup simple.

## Native `.env` loading with Node `process.loadEnvFile`

- **Choice**: Load root `.env` conditionally via Node's built-in `process.loadEnvFile` outside `NODE_ENV=test`.
- **Alternative**: Adding the `dotenv` package.
- **Reason**: Built directly into Node 22+, avoids an extra dependency, and keeps test runs isolated from developer `.env` files.

## Local MongoDB runtime via Docker

- **Choice**: Run MongoDB in a local Docker container (`mongo:7`) for development, while tests run against `mongodb-memory-server`.
- **Alternative**: Installing native `mongod` or relying solely on Atlas.
- **Reason**: Native `mongod` is not installed on the development machine, while Docker lets us run a real MongoDB instance locally and test failure cases (such as `/api/health` returning `503` when stopped) cleanly. (Note: when Docker Desktop daemon is unavailable in shell, we verified local development using the cached `mongod 7.0.24` binary from `mongodb-memory-server` bound to `.data/mongo`.)

## SSRF guard and DNS rebinding prevention

- **Choice**: Resolve DNS once via `dns.lookup(..., { all: true, verbatim: true })`, reject if any returned IP falls into private/loopback/link-local/CGNAT/reserved/IPv4-mapped IPv6 ranges, and pass a custom `createPinnedLookup` to `http.request`/`https.request` with `agent: false` and no redirect following.
- **Alternative**: Using `fetch()` without IP pinning, or relying on `req.setTimeout` alone.
- **Reason**: Validating DNS and connecting separately is vulnerable to DNS rebinding (TOCTOU). Pinning the resolved IP in `lookup` (handling Node 20+ `autoSelectFamily` `{ all: true }` callbacks) ensures the socket connects only to the validated IP, `agent: false` avoids stale keep-alive reuse, and an overall wall-clock timer enforces `timeoutMs` even on slow-drip responses.

## Atomic scheduler claiming

- **Choice**: Select up to `10 - inFlight.size` due services ordered by `nextCheckAt` and claim each with `findOneAndUpdate({ _id, nextCheckAt: { $lte: now } }, { $set: { nextCheckAt: nextRun } })`, discarding results if the service no longer exists when the check finishes.
- **Alternative**: Locking services in memory or querying and updating in two separate steps.
- **Reason**: Database-level atomic compare-and-set prevents duplicate checks for a due service and ensures deleting a service mid-check leaves no orphaned checks.

## Database-backed streaks and partial unique index for incidents

- **Choice**: Persist `failStreak`, `successStreak`, `failureStart`, and `failureFirstError` on the `Service` document, enforce one open incident per service via a MongoDB partial unique index (`{ serviceId: 1 }` where `status: 'open'`), and emit `ensure_open` whenever a check lands in `down`.
- **Alternative**: Tracking streaks in process memory or opening incidents only on the exact `failing -> down` edge.
- **Reason**: Storing streaks in MongoDB lets the scheduler resume mid-outage after restarts without losing `startedAt` or `firstError`. Emitting `ensure_open` for every check in `down` makes incident creation repeatable after a crash between updating `Service` and inserting `Incident`, while the partial unique index stops duplicate open incidents at the database level.

## Server-Sent Events (SSE) with per-app event bus

- **Choice**: Use a lightweight per-instance `createEventBus()` broadcasting over `GET /api/events` (`text/event-stream`) with `: ping` heartbeats and clean connection teardown on shutdown.
- **Alternative**: WebSockets (`ws`) or polling only.
- **Reason**: Updates flow strictly server-to-client, SSE works over standard HTTP with native browser `EventSource` reconnection, and injecting `eventBus` per app avoids shared module-level state across test suites.

## Raw-body HMAC verification before JSON parsing

- **Choice**: Mount `/api/deploys` with `express.raw({ type: '*/*' })` before global `express.json()`, verify `sha256=` HMAC in constant time over the exact `Buffer`, and parse JSON only after signature verification succeeds.
- **Alternative**: Running `express.json()` first with a `verify` callback or hashing `JSON.stringify(req.body)`.
- **Reason**: Re-serializing JSON alters whitespace and key ordering, breaking valid signatures; verifying before `express.json()` also rejects unauthenticated malformed payloads with `401` rather than `400`.

## Read-time suspect deploy calculation

- **Choice**: Compute `suspectDeploy` and `precedingDeploys` in `getIncidentById` from `[startedAt - 30m, startedAt]` using pure `selectSuspectDeploys()` instead of storing a foreign key on `Incident`.
- **Alternative**: Snapshotting `suspectDeployId` when an incident opens.
- **Reason**: Computing on read ensures late-arriving deploy webhooks still surface on the incident without backfill jobs.

## Batched overview sparklines and `GET /api/services/:id/deploys`

- **Choice**: Return the trailing 20 `recentChecks` per service in `GET /api/services` via a single aggregation, and add `GET /api/services/:id/deploys?from&to` for range-selected service charts.
- **Alternative**: Issuing N+1 `/checks` calls from the overview page or omitting deploy markers on the service latency chart.
- **Reason**: Keeps initial overview load to two parallel requests while updating sparklines in-place from SSE `check.recorded` events, and gives the service chart exact deploy markers for `[from, to]`.

## Deterministic pure `buildFrame(events, time)` replay reconstruction

- **Choice**: Return normalized `events` (`deploy`, `check`, `incident_opened`, `incident_resolved`) plus `initialState` from `GET /api/incidents/:id/replay`, and reconstruct state at any timestamp via pure `buildFrame(events, time)` with deterministic tie-breaking (`deploy < check < incident_opened < incident_resolved`).
- **Alternative**: Precomputing replay frames on the server or storing snapshots per check.
- **Reason**: Pure client-side reconstruction supports arbitrary forward/backward scrubbing, speed multipliers (`1×`, `10×`, `60×`), and keyboard stepping without extra network calls, while sharing exact transition logic verified against stored MongoDB records.

## Fast-fail database middleware and single-binary Vitest pre-warm

- **Choice**: Return `503 DATABASE_UNAVAILABLE` immediately on API data routes when Mongoose is disconnected, trigger reconnect retries on `disconnected` events, and pre-warm `mongodb-memory-server` once in Vitest `globalSetup.js` alongside `.gitattributes` LF normalization.
- **Alternative**: Letting Mongoose buffer commands for 10 s and letting parallel Vitest workers race to download `mongod` on a fresh clone.
- **Reason**: Observed failures during database-drop manual drills and fresh-clone testing on Windows (`10 s` hook timeout across 7 concurrent workers and `CRLF` Prettier mismatches) proved both safeguards necessary for reliable fresh-clone runs.

## Manual theme toggle paired with `prefers-color-scheme`

- **Choice**: Layer an explicit `data-theme="light"|"dark"` override persisted in `localStorage` (`blackbox_theme`) in `AppHeader.jsx` alongside `prefers-color-scheme: dark` media tokens and cool slate inset surfaces (`--surface-inset`) in `client/src/styles/tokens.css`.
- **Alternative**: Relying exclusively on OS system preference without a UI control.
- **Reason**: Lets operators switch between daylight and darkroom inspection views directly inside the top instrument bar without leaving the active incident or chart while preserving high contrast and `DESIGN.md` semantic palette tokens.

## Human-readable timeout seconds & SSE-safe form identity

- **Choice**: Display and validate service timeouts in seconds in `ServiceForm.jsx` while converting via `Math.round(seconds * 1000)` (`timeoutSecToMs`) to preserve the integer millisecond backend API contract (`100..3599999`), key the edit form on `service.id` (instead of `service.updatedAt`), and ignore background SSE updates while `dirty` is true.
- **Alternative**: Exposing raw milliseconds in forms and remounting `<ServiceForm>` on `service.updatedAt`.
- **Reason**: Reading `ServicePage.jsx` and `scheduler.js` proved that scheduled checks mutate `Service.updatedAt` every 10–30 seconds via Mongoose timestamps, causing SSE `check.recorded` events to remount Settings and wipe active edits. Seconds inputs plus `service.id` keying and synchronous `valuesRef` updates keep typing resilient without changing backend schemas.

## Tinted segmented presets alongside a single primary CTA

- **Choice**: Style check interval (`10 s`, `30 s`, `1 min`, `5 min`, `Custom`), expected HTTP status (`200 OK`, `201`, `204`, `Custom`), overview filter, and range selectors as inset segmented controls with elevated active pills (`--surface` + `--accent` outline), reserving the solid `--accent` fill exclusively for the primary submit/page CTA.
- **Alternative**: Rendering multiple solid accent buttons or plain browser number boxes.
- **Reason**: Satisfies `DESIGN.md`'s rule limiting each view to one primary CTA while delivering fast Apple-style segmented selection and auto-opening custom inputs when editing non-preset service configurations.

## Flight-recorder visual system, synchronized time tape, and flush replay geometry

- **Choice**: Adopt Instrument Sans (`font-stretch: 85%` at `40/44` display weight `600`) paired with IBM Plex Mono exclusively for URLs, SHAs, timestamps, and latencies; reserve `--recorder` orange strictly for the logo mark and active replay playhead; build a pure tested `tapeMath.js` projection so `OverviewPage` rows share a single aligned 30-minute time strip (`-30m .. now`, `10 m` mobile); align `IncidentPage`'s large `<Tape>`, playhead scrubber (`calc(100% + 8px)` offset by half-thumb `-4px`), and `flushX` `<LatencyChart>` to identical left/right pixel bounds above a 12-column (`7 / 5`) Suspect Deploy + Event Log split; and move Settings/Delete on `ServicePage` behind an `"Edit service"` disclosure paired with a 520 px left / live summary right layout for `Add/Edit service`.
- **Alternative**: Retaining uniform card grids, detached sparklines without shared time axes, pill controls, and inline settings forms below charts.
- **Reason**: Makes correlated outages visually align vertically at a glance on Overview, prevents horizontal drift between tape ticks, scrubber needles, and latency traces during replay scrubbing, eliminates narrative section copy so Add Service fits inside `1440×900`, and keeps service inspection calm by hiding write operations until requested.

## 2026-12-12 local review

Use the service revision to discard obsolete scheduled work while preserving checks across renames. Serve the built client through the API process with explicit production configuration.
