# Blackbox engineering review

12 December 2026 · Local redesign branch

## Release decision

Ready for local evaluation. Before a shared rollout, restrict access to monitoring data, exercise browser workflows and measure scheduler lag under realistic load. The review covered service configuration, check scheduling, live updates, incident investigation and hosting.

## Findings and evidence

| Priority | Finding                                                                                                                                                         | Change and evidence                                                                                                                                                                                                                                                                                                       |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | Concurrent settings edits could combine a 15 second timeout with a 10 second interval. Checks started before a settings change could describe the wrong target. | Four regression cases failed before the fix. servicesService and scheduler now compare the settings revision at write and claim time. The services and scheduler suites cover overlapping writes, obsolete checks and renames. Existing failure streaks remain. A later edit from an old form can still overwrite values. |
| High     | ServicePage registered callbacks under keys the live hook ignored and listened for check.completed.                                                             | Wired onEvent and onReconnect to the actual check.recorded and deploy.recorded events and service and incident updates. Superseded snapshot requests are cancelled. Verify reconnect in two browser tabs before release.                                                                                                  |
| High     | Replay could omit quiet time because the controller ignored windowStart and windowEnd.                                                                          | Tests cover server bounds and static rendering of the scrubber and jump controls. Replay also handles a subsequent outage after recovery.                                                                                                                                                                                 |
| Medium   | Expanding 259,200 values into a single maximum call reproduced RangeError.                                                                                      | Iterative scaling passes the large fixture. Memoized chart and replay work reduces repeat calculations. This fixture measures correctness only.                                                                                                                                                                           |
| Medium   | A separate frontend server complicated production routing.                                                                                                      | npm start serves the build and API together. Hosting and environment tests cover route separation and configuration checks.                                                                                                                                                                                               |

## Verification

- npm test passed 66 server and 21 client tests. One run missed a healthy request's 150 ms deadline. The fixture now gives normal requests 2 seconds and explicitly exercises timeout at 150 ms.
- npm run lint, npm run format:check and npm run build passed. JavaScript bundle measured 112.61 kB gzip.
- A separate production process with temporary MongoDB returned 200 for the root, new service, docs, incident deep link, built asset, health and services. Unknown API and asset paths returned JSON 404.
- Five separate Chrome workflows passed against a temporary database, including a full outage and recovery. Keyboard coverage, cross-browser behavior and file downloads remain unverified.

## Next release gates

1. Restrict dashboard, read API and live event access at the proxy. Service URLs and deployment metadata are readable without an admin key. Keep credentials out of monitored URLs. Review exported first-error text before sharing.
2. Exercise a failure and recovery in two tabs. Disconnect one tab and verify convergence after reconnect. Check replay jumps, JSON download, keyboard focus, narrow screens and deletion confirmation.
3. Test restart between check persistence and incident updates. Multiple writes can leave state inconsistent after a crash. Add reconciliation and verify idempotence before scaling workers.
4. Benchmark a long outage and many services. Record p95 scheduler delay, event delivery latency, browser memory and transferred bytes. The overview now batches histories into one service request, but payload size grows with service count and long timelines still render many elements. Use results to prioritize batching, pagination or virtualization.
5. Verify backups and restore, TLS, proxy streaming and retention in staging. Keep one always-on application instance until multi-instance event delivery is tested.
