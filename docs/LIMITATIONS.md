# Known limitations

1. **Single server process**: Checks stop when the Node process stops; hosts that sleep will miss scheduled checks.
2. **In-process SSE event bus**: SSE events live in process memory (`eventBus.js`), so scaling beyond one server instance would require an external pub/sub broker and distributed scheduler locking.
3. **Single admin key**: Write actions use one shared `ADMIN_KEY` stored in `sessionStorage` rather than user accounts or roles.
4. **Single check origin**: Checks run from one host, so network failures on that host look like service outages.
5. **Time-based suspect correlation**: Suspect deploys are selected purely by timestamp window (within 30 minutes before `startedAt`); timing indicates correlation, not proof.
6. **30-day check retention**: The `checks` collection uses a 30-day TTL index on `at`, so incidents older than 30 days retain deploy and incident markers without raw latency points.
7. **Development Node version & local MongoDB**: Local environment runs Node `v24.12.0` (plan specifies Node 22). No system `mongod` service is installed locally, so local development runs either against Atlas or a local `mongod` process (for example via Docker or the cached binary from `mongodb-memory-server`).
