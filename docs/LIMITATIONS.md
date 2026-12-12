# Known limitations

1. **Single server process**: Checks stop when the Node process stops; hosts that sleep will miss scheduled checks.
2. **Single admin key**: Write actions use one shared `ADMIN_KEY` rather than user accounts or roles.
3. **Single check origin**: Checks run from one host, so network failures on that host look like service outages.
4. **Time-based suspect correlation**: Suspect deploys are selected purely by timestamp window (within 30 minutes before `startedAt`); timing indicates correlation, not proof.
5. **30-day check retention**: The `checks` collection uses a 30-day TTL index on `at`, so incidents older than 30 days cannot be replayed in full.
6. **Development Node version**: Local environment runs Node `v24.12.0` rather than Node 22 LTS specified in `Plan.txt`.
