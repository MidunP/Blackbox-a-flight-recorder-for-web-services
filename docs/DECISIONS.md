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
- **Reason**: Native `mongod` is not installed on the development machine, while Docker lets us run a real MongoDB instance locally and test failure cases (such as `/api/health` returning `503` when stopped) cleanly.
