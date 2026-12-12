import mongoose from 'mongoose';

/**
 * Connects Mongoose to MongoDB with a short selection timeout.
 * @param {string} uri
 */
export async function connectDatabase(uri) {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
  });
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
}

/**
 * Disconnects the active Mongoose connection.
 */
export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

/**
 * Verifies live database connectivity by pinging the MongoDB server.
 * @returns {Promise<boolean>}
 */
export async function pingDatabase() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }
  try {
    await mongoose.connection.db.admin().ping();
    return true;
  } catch {
    return false;
  }
}

/**
 * Connects to MongoDB and retries in the background on failure so the HTTP process stays alive.
 * @param {string} uri
 * @param {{ info: Function, warn: Function, error: Function }} log
 * @param {number} [retryMs]
 * @returns {{ stop: () => void }}
 */
export function startDatabaseConnectionLoop(uri, log, retryMs = 5000) {
  let stopped = false;
  let timerId = null;
  let connecting = false;

  function scheduleRetry() {
    if (stopped || timerId || connecting) {
      return;
    }
    timerId = setTimeout(() => {
      timerId = null;
      void attempt();
    }, retryMs);
    timerId.unref();
  }

  function handleDisconnected() {
    log.warn('MongoDB disconnected');
    scheduleRetry();
  }

  function handleError(err) {
    log.error('MongoDB connection error', { message: err.message });
  }

  mongoose.connection.on('disconnected', handleDisconnected);
  mongoose.connection.on('error', handleError);

  async function attempt() {
    if (stopped || connecting || mongoose.connection.readyState === 1) {
      return;
    }
    connecting = true;
    try {
      await connectDatabase(uri);
      log.info('MongoDB connected');
    } catch (err) {
      log.error('MongoDB connection failed; retrying', {
        message: err instanceof Error ? err.message : String(err),
        retryMs,
      });
    } finally {
      connecting = false;
      if (!stopped && mongoose.connection.readyState !== 1) {
        scheduleRetry();
      }
    }
  }

  void attempt();

  return {
    stop() {
      stopped = true;
      mongoose.connection.off('disconnected', handleDisconnected);
      mongoose.connection.off('error', handleError);
      if (timerId) {
        clearTimeout(timerId);
        timerId = null;
      }
    },
  };
}
