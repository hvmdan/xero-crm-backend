import { Test } from '@nestjs/testing';
import { CustomerType } from '@prisma/client';
import { CustomersService } from './customers.service';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';

describe('CustomersService', () => {
  let service: CustomersService;
  const prisma = {
    customer: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'c1', tenantId: 't1' }),
      update: jest.fn(),
      delete: jest.fn(),
    },
    user: { findFirst: jest.fn() },
    team: { findFirst: jest.fn() },
    tag: { count: jest.fn().mockResolvedValue(0) },
    activity: jest.fn(),
    note: jest.fn(),
    emailMessage: jest.fn(),
    whatsAppMessage: jest.fn(),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const events = { emit: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        CustomersService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: audit },
        { provide: EventBusService, useValue: events },
      ],
    }).compile();
    service = module.get(CustomersService);
  });

  it('scopes list queries by tenant', async () => {
    await service.findAll('t1', { page: 1, limit: 20, sortOrder: 'desc' } as never);
    expect(prisma.customer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tenantId: 't1' }) }),
    );
  });

  it('adds the TEAM visibility predicate to list and count queries', async () => {
    const user = {
      id: 'u1',
      tenantId: 't1',
      roles: ['SALES_REP'],
      teamIds: ['team1'],
      visibilityMode: 'TEAM',
    } as unknown as AuthenticatedUser;
    await service.findAll('t1', { page: 1, limit: 20, sortOrder: 'desc' } as never, user);
    const findWhere = (prisma.customer.findMany as jest.Mock).mock.calls[0][0].where;
    const countWhere = (prisma.customer.count as jest.Mock).mock.calls[0][0].where;
    expect(findWhere.AND).toEqual([
      { OR: [{ ownerId: 'u1' }, { teamId: { in: ['team1'] } }, { ownerId: null, teamId: null }] },
    ]);
    expect(countWhere).toEqual(findWhere);
  });

  it('hides a record outside the user ownership and teams', async () => {
    const user = {
      id: 'u1',
      tenantId: 't1',
      roles: ['SALES_REP'],
      teamIds: [],
      visibilityMode: 'TEAM',
    } as unknown as AuthenticatedUser;
    prisma.customer.findFirst.mockResolvedValueOnce(null);
    await expect(service.findOne('t1', 'foreign', user)).rejects.toThrow(/not found/i);
    expect(prisma.customer.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ ownerId: 'u1' }, { teamId: { in: [] } }, { ownerId: null, teamId: null }],
        }),
      }),
    );
  });

  it('creates a customer for the given tenant and emits a domain event', async () => {
    await service.create('t1', 'u1', {
      type: CustomerType.COMPANY,
      firstName: 'Jane',
      companyName: 'Acme',
    });
    expect(prisma.customer.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ tenantId: 't1' }) }),
    );
    expect(events.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'customer.created', tenantId: 't1' }),
    );
    expect(audit.record).toHaveBeenCalled();
  });
});
