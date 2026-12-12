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
