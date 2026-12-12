import http from 'node:http';
import https from 'node:https';
import { AppError } from '../lib/errors.js';
import { createPinnedLookup, resolveAndValidateTarget } from '../lib/urlGuard.js';

/**
 * Computes rounded elapsed milliseconds from a hrtime start timestamp.
 * @param {bigint} startNs
 * @returns {number}
 */
function elapsedMs(startNs) {
  return Math.max(0, Math.round(Number(process.hrtime.bigint() - startNs) / 1_000_000));
}

/**
 * Executes a single HTTP/HTTPS GET health check against a service URL.
 * Validates against SSRF and pins the resolved IP to stop DNS rebinding.
 * Never follows redirects and bounds total time (including DNS lookup) to service.timeoutMs.
 *
 * @param {{ url: string, timeoutMs: number, expectedStatus: number }} service
 * @param {{ allowPrivateTargets?: boolean, lookupFn?: Function }} [options]
 * @returns {Promise<{ at: Date, ok: boolean, statusCode: number | null, latencyMs: number, errorType: string | null }>}
 */
export async function executeCheck(service, options = {}) {
  const at = new Date();
  const startNs = process.hrtime.bigint();

  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let activeReq = null;

    function finish(result) {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({
        at,
        ...result,
        latencyMs: elapsedMs(startNs),
      });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      if (activeReq) {
        activeReq.destroy(new Error('Check timed out'));
      }
      finish({
        ok: false,
        statusCode: null,
        errorType: 'timeout',
      });
    }, service.timeoutMs);

    void (async () => {
      let target;
      try {
        target = await resolveAndValidateTarget(service.url, options);
      } catch (err) {
        const errorType =
          err instanceof AppError && err.code === 'SSRF_BLOCKED' ? 'ssrf_blocked' : 'network_error';
        finish({
          ok: false,
          statusCode: null,
          errorType: timedOut ? 'timeout' : errorType,
        });
        return;
      }

      if (settled) {
        return;
      }

      const transport = target.url.protocol === 'https:' ? https : http;
      const pinnedLookup = createPinnedLookup(target.address, target.family);

      const req = transport.request(
        target.url,
        {
          method: 'GET',
          agent: false,
          lookup: pinnedLookup,
          headers: {
            'user-agent': 'Blackbox/0.1',
          },
        },
        (res) => {
          res.resume();
          res.on('end', () => {
            const statusCode = res.statusCode ?? null;
            const ok = statusCode === service.expectedStatus;
            finish({
              ok,
              statusCode,
              errorType: ok ? null : 'unexpected_status',
            });
          });
          res.on('close', () => {
            if (!res.complete) {
              finish({
                ok: false,
                statusCode: timedOut ? null : (res.statusCode ?? null),
                errorType: timedOut ? 'timeout' : 'network_error',
              });
            }
          });
          res.on('error', () => {
            finish({
              ok: false,
              statusCode: null,
              errorType: timedOut ? 'timeout' : 'network_error',
            });
          });
        },
      );

      activeReq = req;

      req.on('error', () => {
        finish({
          ok: false,
          statusCode: null,
          errorType: timedOut ? 'timeout' : 'network_error',
        });
      });

      req.end();
    })();
  });
}
