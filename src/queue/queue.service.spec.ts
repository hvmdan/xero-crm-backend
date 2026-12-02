import { ServiceUnavailableException } from '@nestjs/common';
import { QueueService } from './queue.service';

const add = jest.fn().mockResolvedValue({ id: 'job1' });
const getJob = jest.fn().mockResolvedValue(null);

jest.mock('ioredis', () => {
  return class {
    status = 'ready';
    on() {
      return this;
    }
    quit() {
      return Promise.resolve();
    }
  };
});

jest.mock('bullmq', () => ({
  Queue: class {
    add = add;
    getJob = getJob;
    close() {
      return Promise.resolve();
    }
  },
}));

describe('QueueService fail-fast behavior', () => {
  const service = new QueueService({ get: jest.fn().mockReturnValue('local') } as never);

  beforeEach(() => {
    jest.clearAllMocks();
    add.mockResolvedValue({ id: 'job1' });
    (service.getConnection() as unknown as { status: string }).status = 'ready';
  });

  it('enqueues when Redis is ready', async () => {
    await expect(service.add('crm-email', 'send-email', { id: 'm1' })).resolves.toBe('job1');
    expect(add).toHaveBeenCalled();
  });

  it('fails fast instead of hanging when Redis is unavailable', async () => {
    (service.getConnection() as unknown as { status: string }).status = 'connecting';
    await expect(service.add('crm-email', 'send-email', { id: 'm2' })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(add).not.toHaveBeenCalled();
  });

  it('fails fast on remove when Redis is unavailable', async () => {
    (service.getConnection() as unknown as { status: string }).status = 'end';
    await expect(service.removeJob('crm-email', 'job1')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(getJob).not.toHaveBeenCalled();
  });
});
