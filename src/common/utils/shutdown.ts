import { Logger } from '@nestjs/common';

type ShutdownHandler = () => void | Promise<void>;

/**
 * Registers idempotent SIGTERM/SIGINT handling. The caller supplies the close
 * callback; this helper never calls process.exit so logs and sockets can flush.
 * Returns an unregister function for tests and embedded use.
 */
export function registerShutdownSignals(close: ShutdownHandler): () => void {
  let closing = false;
  const handler = (): void => {
    if (closing) return;
    closing = true;
    void Promise.resolve()
      .then(close)
      .catch((error: Error) =>
        new Logger('Shutdown').error(`Error while closing resources: ${error.message}`),
      );
  };
  process.on('SIGTERM', handler);
  process.on('SIGINT', handler);
  return () => {
    process.off('SIGTERM', handler);
    process.off('SIGINT', handler);
  };
}
