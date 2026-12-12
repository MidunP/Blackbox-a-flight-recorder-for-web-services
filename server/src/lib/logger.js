/**
 * Writes a single-line structured log record.
 * @param {'info' | 'warn' | 'error'} level
 * @param {string} message
 * @param {Record<string, unknown>} [meta]
 */
function writeLog(level, message, meta) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...(meta && Object.keys(meta).length > 0 ? { meta } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  /**
   * @param {string} message
   * @param {Record<string, unknown>} [meta]
   */
  info(message, meta) {
    writeLog('info', message, meta);
  },
  /**
   * @param {string} message
   * @param {Record<string, unknown>} [meta]
   */
  warn(message, meta) {
    writeLog('warn', message, meta);
  },
  /**
   * @param {string} message
   * @param {Record<string, unknown>} [meta]
   */
  error(message, meta) {
    writeLog('error', message, meta);
  },
};
