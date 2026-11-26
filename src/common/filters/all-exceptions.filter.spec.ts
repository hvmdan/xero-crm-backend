import { ArgumentsHost, BadRequestException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AllExceptionsFilter } from './all-exceptions.filter';

function host(): ArgumentsHost {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  return {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method: 'POST', originalUrl: '/api/v1/customers' }),
    }),
  } as unknown as ArgumentsHost;
}

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;

  beforeEach(() => {
    filter = new AllExceptionsFilter();
  });

  it('maps Prisma unique constraint errors to 409', () => {
    const h = host();
    const error = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '5',
      meta: { target: ['tenantId', 'email'] },
    });
    filter.catch(error, h);
    const status = (h.switchToHttp().getResponse() as { status: jest.Mock }).status;
    expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    const response = status.mock.results[0].value as { json: jest.Mock };
    const body = response.json.mock.calls[0][0] as { message: string; details?: unknown };
    expect(body.message).not.toMatch(/tenantId|email/);
    expect(body.details).toBeUndefined();
  });

  it('maps Prisma not-found errors to 404', () => {
    const h = host();
    const error = new Prisma.PrismaClientKnownRequestError('Record not found', {
      code: 'P2025',
      clientVersion: '5',
    });
    filter.catch(error, h);
    const status = (h.switchToHttp().getResponse() as { status: jest.Mock }).status;
    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
  });

  it('preserves HTTP exception status codes and messages', () => {
    const h = host();
    filter.catch(new BadRequestException('bad input'), h);
    const status = (h.switchToHttp().getResponse() as { status: jest.Mock }).status;
    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
  });

  it('returns a generic 500 for unknown errors', () => {
    const h = host();
    filter.catch(new Error('database password leaked'), h);
    const status = (h.switchToHttp().getResponse() as { status: jest.Mock }).status;
    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
  });
});
