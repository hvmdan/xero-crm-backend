import { Test } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { CustomFieldEntity, CustomFieldType, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { CustomFieldsService } from './custom-fields.service';
import { CreateCustomFieldDto, SetValuesDto, UpdateCustomFieldDto } from './dto/custom-fields.dto';

describe('CustomFieldsService validation', () => {
  let service: CustomFieldsService;
  let fields: Array<Record<string, unknown>>;
  let requiredFields: Array<Record<string, unknown>>;
  let storedRequiredValues: Array<Record<string, unknown>>;

  const prisma = {
    customer: { findFirst: jest.fn() },
    customField: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    customFieldValue: {
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };

  const textField = (overrides: Record<string, unknown> = {}) => ({
    id: 'f-text',
    tenantId: 't1',
    entity: CustomFieldEntity.CUSTOMER,
    name: 'notes',
    label: 'Notes',
    type: CustomFieldType.TEXT,
    isRequired: false,
    isActive: true,
    options: [],
    defaultValue: null,
    position: 0,
    ...overrides,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    fields = [textField()];
    requiredFields = [];
    storedRequiredValues = [];
    prisma.customer.findFirst.mockResolvedValue({ id: 'c1' });
    prisma.customField.findMany.mockImplementation(async (args: { where: { isRequired?: boolean } }) =>
      args.where.isRequired ? requiredFields : fields,
    );
    prisma.customFieldValue.findMany.mockImplementation(async (args: { where: { fieldId?: unknown } }) =>
      args.where.fieldId && typeof args.where.fieldId === 'object'
        ? storedRequiredValues
        : [],
    );
    prisma.customFieldValue.upsert.mockImplementation(async (args: unknown) => args);
    prisma.$transaction.mockImplementation(async (operations: Promise<unknown>[]) =>
      Promise.all(operations),
    );
    const module = await Test.createTestingModule({
      providers: [
        CustomFieldsService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();
    service = module.get(CustomFieldsService);
  });

  const setValues = (values: Array<{ fieldId: string; value: unknown }>): SetValuesDto => ({
    entity: CustomFieldEntity.CUSTOMER,
    entityId: 'c1',
    values,
  });

  describe('field definitions', () => {
    it('rejects a select field without options', async () => {
      await expect(
        service.createField('t1', 'u1', {
          entity: CustomFieldEntity.CUSTOMER,
          name: 'stage',
          label: 'Stage',
          type: CustomFieldType.SELECT,
          options: [],
        } as CreateCustomFieldDto),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.customField.create).not.toHaveBeenCalled();
    });

    it('normalizes options and a typed default value', async () => {
      prisma.customField.findFirst.mockResolvedValue(null);
      prisma.customField.create.mockImplementation(async (args: { data: unknown }) => args.data);
      await service.createField('t1', 'u1', {
        entity: CustomFieldEntity.CUSTOMER,
        name: 'tier',
        label: 'Tier',
        type: CustomFieldType.SELECT,
        options: ['Gold', { label: 'Silver', value: 'S' }],
        defaultValue: 'S',
      } as CreateCustomFieldDto);
      expect(prisma.customField.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            options: [
              { label: 'Gold', value: 'Gold' },
              { label: 'Silver', value: 'S' },
            ],
            defaultValue: 'S',
          }),
        }),
      );
    });

    it('rejects moving a field to a different entity', async () => {
      prisma.customField.findFirst.mockResolvedValue(textField());
      await expect(
        service.updateField('t1', 'u1', 'f-text', {
          entity: CustomFieldEntity.CONTACT,
        } as UpdateCustomFieldDto),
      ).rejects.toThrow(/cannot be moved/i);
    });

    it('rejects a type change that invalidates stored values', async () => {
      prisma.customField.findFirst.mockResolvedValue(textField());
      prisma.customFieldValue.findMany.mockResolvedValue([{ value: 'not-a-number' }]);
      await expect(
        service.updateField('t1', 'u1', 'f-text', {
          type: CustomFieldType.NUMBER,
        } as UpdateCustomFieldDto),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.customField.update).not.toHaveBeenCalled();
    });
  });

  describe('setValues', () => {
    it('rejects a value that does not match the field type', async () => {
      fields = [textField({ type: CustomFieldType.NUMBER })];
      await expect(
        service.setValues('t1', 'u1', setValues([{ fieldId: 'f-text', value: 'abc' }])),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.customFieldValue.upsert).not.toHaveBeenCalled();
    });

    it('rejects duplicate field submissions', async () => {
      await expect(
        service.setValues('t1', 'u1', setValues([
          { fieldId: 'f-text', value: 'a' },
          { fieldId: 'f-text', value: 'b' },
        ])),
      ).rejects.toThrow(/only be submitted once/i);
    });

    it('rejects an empty required value', async () => {
      const field = textField({ isRequired: true });
      fields = [field];
      requiredFields = [field];
      await expect(
        service.setValues('t1', 'u1', setValues([{ fieldId: 'f-text', value: '   ' }])),
      ).rejects.toThrow(/required/i);
      expect(prisma.customFieldValue.upsert).not.toHaveBeenCalled();
    });

    it('allows a partial update when the required value is already stored', async () => {
      const required = textField({ id: 'f-required', isRequired: true });
      const optional = textField({ id: 'f-optional', name: 'other', label: 'Other' });
      fields = [optional];
      requiredFields = [required];
      storedRequiredValues = [{ fieldId: 'f-required', value: 'already set' }];

      await service.setValues('t1', 'u1', setValues([{ fieldId: 'f-optional', value: 'hello' }]));

      expect(prisma.customFieldValue.upsert).toHaveBeenCalledTimes(1);
    });

    it('rejects when a required field has no stored or submitted value', async () => {
      fields = [textField()];
      requiredFields = [textField({ id: 'f-required', isRequired: true })];
      await expect(
        service.setValues('t1', 'u1', setValues([{ fieldId: 'f-text', value: 'hello' }])),
      ).rejects.toThrow(/Required fields missing/i);
      expect(prisma.customFieldValue.upsert).not.toHaveBeenCalled();
    });

    it('normalizes numeric strings before persisting', async () => {
      fields = [textField({ type: CustomFieldType.NUMBER })];
      await service.setValues('t1', 'u1', setValues([{ fieldId: 'f-text', value: '42.5' }]));
      expect(prisma.customFieldValue.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ value: 42.5 }),
          update: { value: 42.5 },
        }),
      );
    });

    it('stores JSON null when clearing an optional value', async () => {
      await service.setValues('t1', 'u1', setValues([{ fieldId: 'f-text', value: '' }]));
      expect(prisma.customFieldValue.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: { value: Prisma.JsonNull },
        }),
      );
    });
  });
});
