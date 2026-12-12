/**
 * Creates an in-process Server-Sent Events (SSE) broadcaster.
 * @param {{ heartbeatMs?: number }} [options]
 */
export function createEventBus(options = {}) {
  const { heartbeatMs = 25000 } = options;
  const clients = new Set();
  let seq = 0;

  /**
   * Formats and writes an SSE frame to one response stream.
   * @param {import('express').Response} res
   * @param {number} id
   * @param {string} event
   * @param {unknown} data
   */
  function writeEvent(res, id, event, data) {
    res.write(`id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  return {
    /**
     * Subscribes an HTTP response as an SSE stream until closed.
     * @param {import('express').Request} req
     * @param {import('express').Response} res
     */
    subscribe(req, res) {
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const timer = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          cleanup();
        }
      }, heartbeatMs);
      timer.unref();

      const client = { res, timer };
      clients.add(client);

      let cleaned = false;
      function cleanup() {
        if (cleaned) {
          return;
        }
        cleaned = true;
        clearInterval(timer);
        clients.delete(client);
      }

      req.on('close', cleanup);
      res.on('close', cleanup);

      seq += 1;
      writeEvent(res, seq, 'connected', { ts: new Date().toISOString() });
    },

    /**
     * Broadcasts an event to all currently connected SSE clients.
     * @param {string} event
     * @param {unknown} payload
     */
    publish(event, payload) {
      seq += 1;
      const id = seq;
      for (const client of [...clients]) {
        try {
          writeEvent(client.res, id, event, payload);
        } catch {
          clearInterval(client.timer);
          clients.delete(client);
        }
      }
    },

    /**
     * Closes all open SSE connections for clean server shutdown.
     */
    closeAll() {
      for (const client of [...clients]) {
        clearInterval(client.timer);
        try {
          client.res.end();
        } catch {
          // Stream already closed.
        }
        clients.delete(client);
      }
    },

    clientCount() {
      return clients.size;
    },
  };
}
