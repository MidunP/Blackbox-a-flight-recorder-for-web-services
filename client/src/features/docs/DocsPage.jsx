import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatExactTime } from '../../api/format.js';
import { AppHeader } from '../../components/AppHeader.jsx';
import { StatusMark } from '../../components/StatusMark.jsx';
import { Tape } from '../../components/Tape.jsx';
import { DESKTOP_WINDOW_MINUTES } from '../../components/tapeMath.js';
import { buildFrame } from '../replay/buildFrame.js';
import styles from './DocsPage.module.css';

const INTERVAL_CHOICES = [10, 30, 60, 300];
const BASE_TIME = 1_700_000_000_000;
const SIM_WINDOW_START = BASE_TIME;
const SIM_WINDOW_END = BASE_TIME + DESKTOP_WINDOW_MINUTES * 60_000;

const INITIAL_SIM_CHECKS = [
  { id: 'doc-c1', at: BASE_TIME + 4 * 60_000, ok: true, statusCode: 200, latencyMs: 74 },
  { id: 'doc-c2', at: BASE_TIME + 8 * 60_000, ok: true, statusCode: 200, latencyMs: 88 },
  { id: 'doc-c3', at: BASE_TIME + 12 * 60_000, ok: true, statusCode: 200, latencyMs: 95 },
];

const REPLAY_MODEL_START = BASE_TIME;
const REPLAY_MODEL_END = BASE_TIME + 10 * 60_000;
const REPLAY_MODEL_EVENTS = [
  {
    id: 'rm-c1',
    type: 'check',
    at: new Date(BASE_TIME + 60_000).toISOString(),
    ok: true,
    statusCode: 200,
    latencyMs: 82,
  },
  {
    id: 'rm-c2',
    type: 'check',
    at: new Date(BASE_TIME + 150_000).toISOString(),
    ok: true,
    statusCode: 200,
    latencyMs: 91,
  },
  {
    id: 'rm-d1',
    type: 'deploy',
    at: new Date(BASE_TIME + 240_000).toISOString(),
    commitSha: 'a1f9c3e',
    message: 'switch payment client',
    author: 'R. Kumar',
  },
  {
    id: 'rm-c3',
    type: 'check',
    at: new Date(BASE_TIME + 360_000).toISOString(),
    ok: false,
    statusCode: 500,
    latencyMs: 14,
    errorType: 'unexpected_status',
  },
  {
    id: 'rm-c4',
    type: 'check',
    at: new Date(BASE_TIME + 400_000).toISOString(),
    ok: false,
    statusCode: 500,
    latencyMs: 12,
    errorType: 'unexpected_status',
  },
  {
    id: 'rm-c5',
    type: 'check',
    at: new Date(BASE_TIME + 440_000).toISOString(),
    ok: false,
    statusCode: 500,
    latencyMs: 15,
    errorType: 'unexpected_status',
  },
  {
    id: 'rm-io',
    type: 'incident_opened',
    at: new Date(BASE_TIME + 440_000).toISOString(),
    startedAt: new Date(BASE_TIME + 360_000).toISOString(),
    firstError: 'HTTP 500',
  },
  {
    id: 'rm-c6',
    type: 'check',
    at: new Date(BASE_TIME + 510_000).toISOString(),
    ok: true,
    statusCode: 200,
    latencyMs: 78,
  },
  {
    id: 'rm-c7',
    type: 'check',
    at: new Date(BASE_TIME + 560_000).toISOString(),
    ok: true,
    statusCode: 200,
    latencyMs: 71,
  },
  { id: 'rm-ir', type: 'incident_resolved', at: new Date(BASE_TIME + 560_000).toISOString() },
];

const REPLAY_MODEL_CHECKS = REPLAY_MODEL_EVENTS.filter((e) => e.type === 'check');
const REPLAY_MODEL_DEPLOYS = REPLAY_MODEL_EVENTS.filter((e) => e.type === 'deploy').map((d) => ({
  ...d,
  deployedAt: d.at,
}));

function evaluateSimState(checks) {
  let state = 'unknown';
  let failStreak = 0;
  let successStreak = 0;

  for (const check of checks) {
    if (check.ok) {
      failStreak = 0;
      if (state === 'down') {
        successStreak += 1;
        if (successStreak >= 2) {
          state = 'healthy';
        }
      } else {
        state = 'healthy';
        successStreak += 1;
      }
    } else {
      successStreak = 0;
      failStreak += 1;
      if (state !== 'down') {
        state = failStreak >= 3 ? 'down' : 'failing';
      }
    }
  }
  return { state, failStreak, successStreak };
}

export function DocsPage() {
  const [intervalSec, setIntervalSec] = useState(30);
  const [simChecks, setSimChecks] = useState(INITIAL_SIM_CHECKS);
  const [simDeploys, setSimDeploys] = useState([]);
  const [latestTickId, setLatestTickId] = useState(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [replayTimeMs, setReplayTimeMs] = useState(REPLAY_MODEL_START + 440_000);

  const simStatus = useMemo(() => evaluateSimState(simChecks), [simChecks]);
  const replayFrame = useMemo(
    () => buildFrame(REPLAY_MODEL_EVENTS, replayTimeMs, { initialState: 'healthy' }),
    [replayTimeMs],
  );

  function appendSimCheck(ok, latencyMs, statusCode) {
    const id = `doc-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    setSimChecks((prev) => {
      const lastMs = prev.length > 0 ? prev[prev.length - 1].at : SIM_WINDOW_START + 12 * 60_000;
      const nextMs = Math.min(SIM_WINDOW_END - 30_000, lastMs + 90_000);
      return [
        ...prev,
        {
          id,
          at: nextMs,
          ok,
          latencyMs,
          statusCode,
          errorType: ok ? null : 'unexpected_status',
        },
      ];
    });
    setLatestTickId(id);
  }

  function appendSimDeploy() {
    setSimDeploys((prev) => {
      if (prev.length > 0) return prev;
      const lastMs =
        simChecks.length > 0 ? simChecks[simChecks.length - 1].at : SIM_WINDOW_START + 12 * 60_000;
      return [
        {
          id: 'doc-dep-1',
          commitSha: 'a1f9c3e',
          message: 'switch payment client',
          author: 'R. Kumar',
          deployedAt: Math.min(SIM_WINDOW_END - 60_000, lastMs + 45_000),
        },
      ];
    });
  }

  function resetSimTape() {
    setSimChecks(INITIAL_SIM_CHECKS);
    setSimDeploys([]);
    setLatestTickId(null);
  }

  const webhookPayload = `{\n  "serviceId": "<service-id>",\n  "commitSha": "a1f9c3e",\n  "message": "switch payment client",\n  "author": "R. Kumar",\n  "deployedAt": "2026-12-12T11:40:02.000Z"\n}`;

  async function handleCopyWebhook() {
    try {
      await navigator.clipboard?.writeText(webhookPayload);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts.
    }
  }

  return (
    <>
      <AppHeader />
      <main className={styles.page}>
        <Link to="/" className={styles.backLink}>
          ‹ Overview
        </Link>

        <section className={styles.intro}>
          <h1 className={styles.headline}>How Blackbox works</h1>
          <p className={styles.lead}>
            Blackbox monitors HTTP endpoints on a fixed schedule, turns outages into timestamped
            tapes, matches recent CI deploy webhooks, and lets you replay any incident frame by
            frame.
          </p>

          <div className={styles.introActions}>
            <nav className={styles.anchorNav} aria-label="Documentation sections">
              <a href="#endpoints" className={styles.anchorLink}>
                1. Scheduling &amp; safety
              </a>
              <a href="#tape" className={styles.anchorLink}>
                2. Time tape &amp; rules
              </a>
              <a href="#deploys" className={styles.anchorLink}>
                3. Deploy webhooks
              </a>
              <a href="#replay" className={styles.anchorLink}>
                4. Incident replay
              </a>
              <a href="#local-demo" className={styles.anchorLink}>
                Local demo
              </a>
            </nav>

            <Link to="/services/new" className={styles.primaryCta}>
              Add service
            </Link>
          </div>
        </section>

        <section id="endpoints" className={styles.band}>
          <div className={styles.copyCol}>
            <span className={styles.stepLabel}>Step 1 · Endpoint probing</span>
            <h2 className={styles.bandTitle}>Scheduled checks that cannot overlap</h2>
            <p className={styles.bandBody}>
              A single background scheduler ticks every second, claims due services atomically in
              MongoDB, and runs bounded concurrent HTTP GET requests without following redirects.
            </p>
            <ul className={styles.bulletList}>
              <li>
                Intervals range from 10 s to 3600 s; timeouts stay strictly under the interval.
              </li>
              <li>
                DNS lookup resolves once and pins the socket IP to prevent SSRF and rebinding.
              </li>
              <li>Writes verify your shared admin key from this browser tab only.</li>
            </ul>
          </div>

          <div className={styles.demoCol}>
            <div className={styles.panel}>
              <div className={styles.panelHeader}>
                <h3 className={styles.panelTitle}>Cadence rule calculator</h3>
                <span className={styles.panelCaption}>Rule model</span>
              </div>

              <div className={styles.controlRow} role="group" aria-label="Example interval">
                {INTERVAL_CHOICES.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`${styles.ctrlButton} ${intervalSec === sec ? styles.ctrlActive : ''} tabular`}
                    aria-pressed={intervalSec === sec}
                    onClick={() => setIntervalSec(sec)}
                  >
                    <span className={styles.mono}>{sec} s</span>
                  </button>
                ))}
              </div>

              <div className={styles.ruleGrid}>
                <div className={styles.ruleMetric}>
                  <span className={styles.ruleLabel}>Check interval</span>
                  <span className={`${styles.ruleValue} ${styles.mono}`}>{intervalSec} s</span>
                </div>
                <div className={styles.ruleMetric}>
                  <span className={styles.ruleLabel}>Max allowed timeout</span>
                  <span className={`${styles.ruleValue} ${styles.mono}`}>
                    {(intervalSec - 0.1).toFixed(1)} s
                  </span>
                </div>
                <div className={styles.ruleMetric}>
                  <span className={styles.ruleLabel}>Outage opens after</span>
                  <span className={`${styles.ruleValue} ${styles.mono}`}>3 fails</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="tape" className={`${styles.band} ${styles.bandFlipped}`}>
          <div className={styles.copyCol}>
            <span className={styles.stepLabel}>Step 2 · The telemetry tape</span>
            <h2 className={styles.bandTitle}>Every check, gap, and deploy on one axis</h2>
            <p className={styles.bandBody}>
              Overview strips share the same time scale so correlated failures line up vertically
              across services. Try appending outcomes on the left to observe the exact state rules.
            </p>
            <ul className={styles.bulletList}>
              <li>
                Green ticks show latency proportionally; missing periods stay blank, never zero.
              </li>
              <li>Three failures in a row mark the service Down and open exactly one incident.</li>
              <li>Two consecutive healthy checks resolve an open incident automatically.</li>
            </ul>
          </div>

          <div className={styles.demoCol}>
            <div className={styles.panel}>
              <div className={styles.panelHeader}>
                <h3 className={styles.panelTitle}>Interactive tape rule model</h3>
                <StatusMark state={simStatus.state} compact />
              </div>

              <Tape
                checks={simChecks}
                deploys={simDeploys}
                windowStartMs={SIM_WINDOW_START}
                windowEndMs={SIM_WINDOW_END}
                newTickId={latestTickId}
              />

              <div className={styles.controlRow}>
                <button
                  type="button"
                  className={styles.ctrlButton}
                  onClick={() => appendSimCheck(true, 84, 200)}
                >
                  + Pass (<span className={styles.mono}>84 ms</span>)
                </button>
                <button
                  type="button"
                  className={styles.ctrlButton}
                  onClick={() => appendSimCheck(true, 240, 200)}
                >
                  + Slow (<span className={styles.mono}>240 ms</span>)
                </button>
                <button
                  type="button"
                  className={styles.ctrlButton}
                  onClick={() => appendSimCheck(false, 14, 500)}
                >
                  + Fail (<span className={styles.mono}>HTTP 500</span>)
                </button>
                <button type="button" className={styles.ctrlButton} onClick={appendSimDeploy}>
                  + Deploy (<span className={styles.mono}>a1f9c3e</span>)
                </button>
                <button type="button" className={styles.ctrlButton} onClick={resetSimTape}>
                  Reset
                </button>
              </div>

              <div className={styles.stateReadout}>
                <span>
                  Checks: <span className={styles.mono}>{simChecks.length}</span>
                </span>
                <span>
                  Fail streak: <span className={styles.mono}>{simStatus.failStreak} / 3</span> ·
                  Pass streak: <span className={styles.mono}>{simStatus.successStreak} / 2</span>
                </span>
              </div>
            </div>
          </div>
        </section>

        <section id="deploys" className={styles.band}>
          <div className={styles.copyCol}>
            <span className={styles.stepLabel}>Step 3 · Deploy webhooks</span>
            <h2 className={styles.bandTitle}>Suspects found by timestamp, never guesswork</h2>
            <p className={styles.bandBody}>
              When CI finishes deploying, it sends a signed POST webhook. Signatures are verified in
              constant time against the exact raw bytes before JSON parsing.
            </p>
            <ul className={styles.bulletList}>
              <li>
                Any deploy in <span className={styles.mono}>30 min</span> before failure start
                qualifies.
              </li>
              <li>Computed on read, so late-arriving webhooks still surface cleanly.</li>
              <li>
                Labeled &ldquo;Suspect deploy&rdquo; rather than root cause — time is evidence.
              </li>
            </ul>
          </div>

          <div className={styles.demoCol}>
            <div className={styles.panel}>
              <div className={styles.panelHeader}>
                <h3 className={styles.panelTitle}>Signed deploy webhook payload</h3>
                <button type="button" className={styles.ctrlButton} onClick={handleCopyWebhook}>
                  {copiedWebhook ? 'Copied' : 'Copy JSON'}
                </button>
              </div>

              <pre className={`${styles.codeBlock} ${styles.mono}`}>{webhookPayload}</pre>

              <div className={styles.panelCaption}>
                Header required: <span className={styles.mono}>x-blackbox-signature: sha256=…</span>{' '}
                over the raw request body. Duplicate deliveries return HTTP 200 without storing a
                second record.
              </div>
            </div>
          </div>
        </section>

        <section id="replay" className={`${styles.band} ${styles.bandFlipped}`}>
          <div className={styles.copyCol}>
            <span className={styles.stepLabel}>Step 4 · Flight-recorder replay</span>
            <h2 className={styles.bandTitle}>Scrub back to the minute before the outage</h2>
            <p className={styles.bandBody}>
              Every incident builds an immutable chronological timeline covering 30 minutes before
              failure start through resolution. Drag the playhead on the left to watch pure frame
              reconstruction in action.
            </p>
            <ul className={styles.bulletList}>
              <li>
                Press Space to play or pause; Left/Right arrows step events; Home/End jump edges.
              </li>
              <li>
                The orange playhead tracks across the shared tape, scrubber, and latency chart.
              </li>
              <li>Click any check or deploy event row to jump straight to that moment.</li>
            </ul>
          </div>

          <div className={styles.demoCol}>
            <div className={styles.panel}>
              <div className={styles.panelHeader}>
                <h3 className={styles.panelTitle}>Interactive replay scrubber</h3>
                <span className={styles.panelCaption}>Uses pure buildFrame()</span>
              </div>

              <Tape
                size="large"
                checks={REPLAY_MODEL_CHECKS}
                deploys={REPLAY_MODEL_DEPLOYS}
                windowStartMs={REPLAY_MODEL_START}
                windowEndMs={REPLAY_MODEL_END}
                playheadMs={replayTimeMs}
              />

              <input
                type="range"
                className={styles.slider}
                min={REPLAY_MODEL_START}
                max={REPLAY_MODEL_END}
                step={5000}
                value={replayTimeMs}
                aria-label="Documentation replay scrubber"
                onChange={(e) => setReplayTimeMs(Number(e.target.value))}
              />

              <div className={`${styles.axisLabels} ${styles.mono}`}>
                <span>{formatExactTime(REPLAY_MODEL_START)}</span>
                <span>{formatExactTime(REPLAY_MODEL_END)}</span>
              </div>

              <div className={styles.stateReadout}>
                <span>
                  Time: <span className={styles.mono}>{formatExactTime(replayTimeMs)}</span>
                </span>
                <span
                  className={
                    replayFrame.state === 'down'
                      ? styles.statusDown
                      : replayFrame.state === 'failing'
                        ? styles.statusWarn
                        : styles.statusOk
                  }
                >
                  State: {replayFrame.state} (fail {replayFrame.failStreak}/3)
                </span>
                <span>
                  Deploy:{' '}
                  <span className={styles.mono}>
                    {replayFrame.latestDeploy ? replayFrame.latestDeploy.commitSha : 'none'}
                  </span>
                </span>
              </div>
            </div>
          </div>
        </section>

        <section id="local-demo" className={styles.demoSection}>
          <h2 className={styles.bandTitle}>Try a real outage locally in 60 seconds</h2>
          <div className={styles.commandGrid}>
            <div className={styles.commandStep}>
              <h3 className={styles.stepTitle}>1. Register demo target</h3>
              <p className={styles.stepDesc}>
                Add the local demo API with a <span className={styles.mono}>10 s</span> interval and{' '}
                <span className={styles.mono}>0.5 s</span> timeout.
              </p>
              <p className={`${styles.cmdSnippet} ${styles.mono}`}>http://127.0.0.1:4000/health</p>
            </div>

            <div className={styles.commandStep}>
              <h3 className={styles.stepTitle}>2. Send simulated bad deploy</h3>
              <p className={styles.stepDesc}>
                Emits a signed webhook and switches the demo endpoint to return HTTP 500.
              </p>
              <p className={styles.cmdSnippet}>npm run demo:bad-deploy</p>
            </div>

            <div className={styles.commandStep}>
              <h3 className={styles.stepTitle}>3. Inspect the incident</h3>
              <p className={styles.stepDesc}>
                After 3 failed checks (~<span className={styles.mono}>30 s</span>), open the
                incident to inspect the suspect SHA and replay tape.
              </p>
            </div>

            <div className={styles.commandStep}>
              <h3 className={styles.stepTitle}>4. Heal and resolve</h3>
              <p className={styles.stepDesc}>
                Restore HTTP 200 on the demo target and watch 2 healthy checks resolve it.
              </p>
              <p className={styles.cmdSnippet}>
                curl -X POST <span className={styles.mono}>http://127.0.0.1:4000/heal</span>
              </p>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
