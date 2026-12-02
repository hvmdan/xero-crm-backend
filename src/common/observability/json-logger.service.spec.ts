import { JsonLoggerService } from './json-logger.service';

describe('JsonLoggerService', () => {
  let logger: JsonLoggerService;
  let stdout: jest.SpyInstance;
  let stderr: jest.SpyInstance;

  beforeEach(() => {
    logger = new JsonLoggerService();
    stdout = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    stderr = jest.spyOn(process.stderr, 'write').mockReturnValue(true);
  });

  afterEach(() => jest.restoreAllMocks());

  it('writes a structured JSON line for log()', () => {
    logger.log('hello', 'Test');
    expect(stdout).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(stdout.mock.calls[0][0] as string);
    expect(entry).toMatchObject({ level: 'log', message: 'hello', context: 'Test' });
    expect(typeof entry.timestamp).toBe('string');
  });

  it('routes errors to stderr with the stack', () => {
    logger.error('boom', 'stack-trace', 'Boot');
    expect(stderr).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(stderr.mock.calls[0][0] as string);
    expect(entry).toMatchObject({
      level: 'error',
      message: 'boom',
      stack: 'stack-trace',
      context: 'Boot',
    });
  });

  it('serializes Error instances to their message', () => {
    logger.warn(new Error('nope'));
    const entry = JSON.parse(stdout.mock.calls[0][0] as string);
    expect(entry.message).toBe('nope');
  });

  it('respects setLogLevels', () => {
    logger.setLogLevels(['error']);
    logger.log('ignored');
    expect(stdout).not.toHaveBeenCalled();
  });
});
