import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CustomFieldEntity, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { buildPaginatedResult, PaginationQueryDto } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { isAdministrator } from '@/common/guards/privileged-role.util';
import { visibleParentWhere } from '@/common/visibility/visibility.util';
import { CreateCustomFieldDto, CreateTagDto, CustomFieldQueryDto, SetValuesDto, UpdateCustomFieldDto, UpdateSettingsDto, UpdateTagDto } from './dto/custom-fields.dto';
import {
  isMissingCustomFieldValue,
  normalizeCustomFieldDefault,
  normalizeCustomFieldOptions,
  normalizeCustomFieldValue,
} from './custom-field-validation';

@Injectable()
export class CustomFieldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async fields(tenantId: string, query: CustomFieldQueryDto) {
    const where: Prisma.CustomFieldWhereInput = {
      tenantId,
      ...(query.entity ? { entity: query.entity } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.customField.findMany({
        where,
        orderBy: [{ entity: 'asc' }, { position: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.customField.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findField(tenantId: string, id: string) {
    const field = await this.prisma.customField.findFirst({ where: { id, tenantId } });
    if (!field) throw new NotFoundException('Custom field not found.');
    return field;
  }

  async createField(tenantId: string, actorId: string, dto: CreateCustomFieldDto) {
    const exists = await this.prisma.customField.findFirst({
      where: { tenantId, entity: dto.entity, name: dto.name },
    });
    if (exists) throw new BadRequestException('A field with this name already exists for the entity.');
    const options = normalizeCustomFieldOptions(dto.type, dto.options, dto.label);
    const defaultValue = normalizeCustomFieldDefault(
      { label: dto.label, type: dto.type, options },
      dto.defaultValue,
    );
    const field = await this.prisma.customField.create({
      data: {
        tenantId,
        entity: dto.entity,
        name: dto.name,
        label: dto.label,
        type: dto.type,
        isRequired: dto.isRequired ?? false,
        options: options as unknown as Prisma.InputJsonValue,
        defaultValue:
          defaultValue === null ? Prisma.DbNull : (defaultValue as Prisma.InputJsonValue),
        position: dto.position ?? 0,
      },
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'CustomField', entityId: field.id });
    return field;
  }

  async updateField(tenantId: string, actorId: string, id: string, dto: UpdateCustomFieldDto) {
    const field = await this.prisma.customField.findFirst({ where: { id, tenantId } });
    if (!field) throw new NotFoundException('Custom field not found.');
    if (dto.entity && dto.entity !== field.entity) {
      throw new BadRequestException('A custom field cannot be moved to a different entity.');
    }

    let name = field.name;
    if (dto.name && dto.name !== field.name) {
      const conflict = await this.prisma.customField.findFirst({
        where: { tenantId, entity: field.entity, name: dto.name, id: { not: id } },
      });
      if (conflict) throw new BadRequestException('A field with this name already exists for the entity.');
      name = dto.name;
    }

    const nextType = dto.type ?? field.type;
    const definitionChanged = dto.type !== undefined || dto.options !== undefined;
    const options = definitionChanged
      ? normalizeCustomFieldOptions(nextType, dto.options ?? field.options, dto.label ?? field.label)
      : (field.options as unknown);

    if (definitionChanged) {
      // Existing values must remain representable under the new type/options.
      const storedValues = await this.prisma.customFieldValue.findMany({
        where: { tenantId, fieldId: id },
        select: { value: true },
      });
      for (const stored of storedValues) {
        normalizeCustomFieldValue(
          { label: field.label, type: nextType, options, isRequired: false },
          stored.value,
        );
      }
    }

    const defaultValue =
      dto.defaultValue !== undefined
        ? normalizeCustomFieldDefault(
            { label: dto.label ?? field.label, type: nextType, options },
            dto.defaultValue,
          )
        : undefined;

    const updated = await this.prisma.customField.update({
      where: { id },
      data: {
        name,
        label: dto.label,
        type: dto.type,
        isRequired: dto.isRequired,
        isActive: dto.isActive,
        position: dto.position,
        ...(definitionChanged
          ? { options: options as unknown as Prisma.InputJsonValue }
          : {}),
        ...(defaultValue !== undefined
          ? {
              defaultValue:
                defaultValue === null
                  ? Prisma.DbNull
                  : (defaultValue as Prisma.InputJsonValue),
            }
          : {}),
      },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'CustomField', entityId: id });
    return updated;
  }

  async removeField(tenantId: string, actorId: string, id: string) {
    await this.prisma.customField.deleteMany({ where: { id, tenantId } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'CustomField', entityId: id });
    return { deleted: true };
  }

  private async assertEntity(tenantId: string, entity: CustomFieldEntity, entityId: string, user?: AuthenticatedUser) {
    let found: { id: string } | null = null;
    switch (entity) {
      case 'CUSTOMER':
        found = await this.prisma.customer.findFirst({ where: { id: entityId, tenantId, ...visibleParentWhere(user, entity.toLowerCase() as 'customer' | 'contact' | 'lead' | 'deal' | 'task') }, select: { id: true } });
        break;
      case 'CONTACT':
        found = await this.prisma.contact.findFirst({ where: { id: entityId, tenantId, ...visibleParentWhere(user, entity.toLowerCase() as 'customer' | 'contact' | 'lead' | 'deal' | 'task') }, select: { id: true } });
        break;
      case 'LEAD':
        found = await this.prisma.lead.findFirst({ where: { id: entityId, tenantId, ...visibleParentWhere(user, entity.toLowerCase() as 'customer' | 'contact' | 'lead' | 'deal' | 'task') }, select: { id: true } });
        break;
      case 'DEAL':
        found = await this.prisma.deal.findFirst({ where: { id: entityId, tenantId, ...visibleParentWhere(user, entity.toLowerCase() as 'customer' | 'contact' | 'lead' | 'deal' | 'task') }, select: { id: true } });
        break;
      case 'TASK':
        found = await this.prisma.task.findFirst({ where: { id: entityId, tenantId, ...visibleParentWhere(user, entity.toLowerCase() as 'customer' | 'contact' | 'lead' | 'deal' | 'task') }, select: { id: true } });
        break;
    }
    if (!found) throw new BadRequestException('Entity does not belong to this tenant.');
  }

  /** Validates and upserts custom field values for any supported entity. */
  async setValues(tenantId: string, actorId: string, dto: SetValuesDto, user?: AuthenticatedUser) {
    await this.assertEntity(tenantId, dto.entity, dto.entityId, user);
    const fieldIds = dto.values.map((value) => value.fieldId);
    if (new Set(fieldIds).size !== fieldIds.length) {
      throw new BadRequestException('Each custom field may only be submitted once.');
    }
    const [fields, requiredFields] = await Promise.all([
      this.prisma.customField.findMany({
        where: { id: { in: fieldIds }, tenantId, entity: dto.entity, isActive: true },
      }),
      this.prisma.customField.findMany({
        where: { tenantId, entity: dto.entity, isActive: true, isRequired: true },
      }),
    ]);
    if (fields.length !== fieldIds.length) {
      throw new BadRequestException('One or more custom fields are invalid for this entity.');
    }

    // Validate and normalize every submitted value before writing anything.
    const fieldsById = new Map(fields.map((field) => [field.id, field]));
    const normalizedValues = new Map<string, unknown>();
    for (const submitted of dto.values) {
      const field = fieldsById.get(submitted.fieldId);
      if (!field) throw new BadRequestException('One or more custom fields are invalid for this entity.');
      normalizedValues.set(
        submitted.fieldId,
        normalizeCustomFieldValue(field, submitted.value),
      );
    }

    // Required fields may already hold a non-empty value, so an update does not
    // have to resend every required field.
    const existingRequired = requiredFields.length
      ? await this.prisma.customFieldValue.findMany({
          where: {
            tenantId,
            entity: dto.entity,
            entityId: dto.entityId,
            fieldId: { in: requiredFields.map((field) => field.id) },
          },
          select: { fieldId: true, value: true },
        })
      : [];
    const satisfied = new Set(
      existingRequired
        .filter((value) => !isMissingCustomFieldValue(value.value))
        .map((value) => value.fieldId),
    );
    for (const fieldId of fieldIds) {
      if (!isMissingCustomFieldValue(normalizedValues.get(fieldId))) satisfied.add(fieldId);
    }
    const missingRequired = requiredFields.filter((field) => !satisfied.has(field.id));
    if (missingRequired.length) {
      throw new BadRequestException(`Required fields missing: ${missingRequired.map((f) => f.name).join(', ')}`);
    }

    const relationKey = {
      CUSTOMER: 'customerId',
      CONTACT: 'contactId',
      LEAD: 'leadId',
      DEAL: 'dealId',
      TASK: 'taskId',
    }[dto.entity];

    if (dto.values.length) {
      await this.prisma.$transaction(
        dto.values.map((value) => {
          const normalized = normalizedValues.get(value.fieldId);
          const jsonValue =
            normalized === null ? Prisma.JsonNull : (normalized as Prisma.InputJsonValue);
          return this.prisma.customFieldValue.upsert({
            where: {
              tenantId_fieldId_entity_entityId: {
                tenantId,
                fieldId: value.fieldId,
                entity: dto.entity,
                entityId: dto.entityId,
              },
            },
            update: { value: jsonValue },
            create: {
              tenantId,
              fieldId: value.fieldId,
              entity: dto.entity,
              entityId: dto.entityId,
              value: jsonValue,
              [relationKey]: dto.entityId,
            },
          });
        }),
      );
    }
    await this.audit.record({
      tenantId,
      actorId,
      action: 'UPDATE',
      entityType: 'CustomFieldValue',
      entityId: dto.entityId,
      changes: { entity: dto.entity, fieldIds },
    });
    return this.getValues(tenantId, dto.entity, dto.entityId);
  }

  getValues(tenantId: string, entity: CustomFieldEntity, entityId: string) {
    return this.prisma.customFieldValue.findMany({
      where: { tenantId, entity, entityId },
      include: { field: { select: { name: true, label: true, type: true } } },
    });
  }

  async tags(tenantId: string, query: PaginationQueryDto) {
    const where = {
      tenantId,
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' as const } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.tag.findMany({
        where,
        orderBy: { name: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.tag.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findTag(tenantId: string, id: string) {
    const tag = await this.prisma.tag.findFirst({ where: { id, tenantId } });
    if (!tag) throw new NotFoundException('Tag not found.');
    return tag;
  }

  async createTag(tenantId: string, dto: CreateTagDto) {
    return this.prisma.tag.create({
      data: { tenantId, name: dto.name, color: dto.color },
    });
  }

  async updateTag(tenantId: string, id: string, dto: UpdateTagDto) {
    const tag = await this.prisma.tag.findFirst({ where: { id, tenantId } });
    if (!tag) throw new NotFoundException('Tag not found.');
    return this.prisma.tag.update({ where: { id }, data: dto });
  }

  async removeTag(tenantId: string, id: string) {
    await this.prisma.tag.deleteMany({ where: { id, tenantId } });
    return { deleted: true };
  }

  async settings(tenantId: string) {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true, name: true, plan: true, status: true } });
    return tenant;
  }

  async updateSettings(tenantId: string, actorId: string, dto: UpdateSettingsDto, user?: AuthenticatedUser) {
    if ('recordVisibility' in dto.settings && !isAdministrator(user?.roles ?? [])) {
      throw new ForbiddenException('Only administrators can change record visibility.');
    }
    const tenant = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { settings: dto.settings as Prisma.InputJsonValue },
      select: { id: true, settings: true },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Tenant', entityId: tenantId, changes: { settings: dto.settings } });
    return tenant;
  }
}
