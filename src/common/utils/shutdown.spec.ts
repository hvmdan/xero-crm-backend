import { registerShutdownSignals } from './shutdown';

describe('registerShutdownSignals', () => {
  it('calls close once for repeated signals', async () => {
    const close = jest.fn().mockResolvedValue(undefined);
    const unregister = registerShutdownSignals(close);
    try {
      process.emit('SIGTERM');
      process.emit('SIGTERM');
      process.emit('SIGINT');
      await new Promise((resolve) => setImmediate(resolve));
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
    }
  });

  it('removes its listeners on unregister', async () => {
    const close = jest.fn().mockResolvedValue(undefined);
    const unregister = registerShutdownSignals(close);
    unregister();
    process.emit('SIGTERM');
    await new Promise((resolve) => setImmediate(resolve));
    expect(close).not.toHaveBeenCalled();
  });
});
