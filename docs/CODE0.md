# Code0 review log

I used Frigga Labs' Code0 extension in VS Code for three reviews of existing code. The checks below were performed separately with Codex assistance. Code0 supplied feedback and did not implement these features.

## 1. How does aggregation reduce dashboard requests?

Code0 identified the aggregation and suggested combining the two lookups under a shared sort and limit. It described the overview as returning 20 checks.

**Verification.** In [listServices](../server/src/services/servicesService.js), the 20-check cap applies to the default list. The dashboard gets both histories in one aggregation over the last 30 minutes. Each service can return up to 360 checks sorted by `at` and 200 deployments sorted by `deployedAt`. [API tests](../server/tests/services.test.js) cover the default limit, the time window and isolation between services.

**Decision.** Keep separate limits. A burst of checks could otherwise hide a deployment that helps explain an outage. This review did not measure latency.

<details>
<summary>Dashboard aggregation review in VS Code</summary>

![Code0 response for aggregation](screenshots/code0-aggregation.png)

</details>

## 2. What happens when a live connection drops?

Code0 traced the event callback and raised the possibility of missed or duplicate updates after reconnecting.

**Verification.** The [event bus](../server/src/lib/eventBus.js) assigns IDs and publishes to connected clients without storing an event backlog. [useLiveEvents](../client/src/api/useLiveEvents.js) signals reconnection and [OverviewPage](../client/src/features/services/OverviewPage.jsx) calls `loadAll` in the background. [History tests](../client/tests/liveHistory.test.js) cover repeated checks and late deployments.

**Decision.** Retain the snapshot refresh. The history tests do not simulate a disconnect. A useful follow-up would delay the reconnect response, deliver a newer event and check whether the older snapshot overwrites it.

<details>
<summary>Event handling and reconnection review in VS Code</summary>

![Code0 response for events](screenshots/code0-events.png)

</details>

## 3. Which startup and logging choices should change?

During an architecture review, Code0 recommended schema validation at startup and structured logs with request identifiers.

**Verification.** [Startup](../server/src/index.js) calls the [Zod environment parser](../server/src/config/env.js) before opening the HTTP listener. [Environment tests](../server/tests/env.test.js) cover missing production settings and example credentials. The [logger](../server/src/lib/logger.js) already emits JSON with timestamps, levels and messages.

**Decision.** Keep the existing parser and logger. Request identifiers would help connect log entries from the same request during incident diagnosis and remain future work.

<details>
<summary>Architecture review excerpt captured while Code0 was responding in VS Code</summary>

![Code0 response for architecture](screenshots/code0-architecture.png)

</details>

## Reproduce the checks

Run from the repository root after installing dependencies. The review run passed 26 server tests and 2 client tests.

```sh
npm -w server test -- services.test.js env.test.js incidentState.test.js incidents.test.js
npm -w client test -- liveHistory.test.js
```
