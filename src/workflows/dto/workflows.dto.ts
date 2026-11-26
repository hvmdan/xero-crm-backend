import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDefined,
  IsEnum,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ExecutionStatus, WorkflowStatus, WorkflowTrigger } from '@prisma/client';
import { PaginationQueryDto } from '@/common/dto/pagination.dto';

export const WORKFLOW_ACTION_TYPES = [
  'CREATE_TASK',
  'ASSIGN_LEAD',
  'SCHEDULE_FOLLOWUP',
  'SEND_NOTIFICATION',
  'SEND_EMAIL',
  'UPDATE_LEAD_STATUS',
] as const;

export class WorkflowActionDto {
  @ApiProperty({ enum: WORKFLOW_ACTION_TYPES })
  @IsIn(WORKFLOW_ACTION_TYPES)
  type: (typeof WORKFLOW_ACTION_TYPES)[number];

  @ApiProperty({ description: 'Action-specific configuration.' })
  @IsObject()
  config: Record<string, unknown>;
}

export class WorkflowConditionDto {
  @ApiProperty({ example: 'payload.score' })
  @IsString()
  field: string;

  @ApiProperty({ example: 'gte' })
  @IsIn(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'in'])
  operator: string;

  // Required so the global ValidationPipe whitelist keeps this property.
  @ApiProperty()
  @IsDefined()
  value: unknown;
}

export class CreateWorkflowDto {
  @ApiProperty()
  @IsString()
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ enum: WorkflowTrigger })
  @IsEnum(WorkflowTrigger)
  trigger: WorkflowTrigger;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  triggerConfig?: Record<string, unknown>;

  @ApiPropertyOptional({ type: [WorkflowConditionDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkflowConditionDto)
  conditions?: WorkflowConditionDto[];

  @ApiProperty({ type: [WorkflowActionDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkflowActionDto)
  actions: WorkflowActionDto[];

  @ApiPropertyOptional({ enum: WorkflowStatus })
  @IsOptional()
  @IsEnum(WorkflowStatus)
  status?: WorkflowStatus;
}

export class UpdateWorkflowDto extends PartialType(CreateWorkflowDto) {}

export class WorkflowQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: WorkflowTrigger })
  @IsOptional()
  @IsEnum(WorkflowTrigger)
  trigger?: WorkflowTrigger;

  @ApiPropertyOptional({ enum: WorkflowStatus })
  @IsOptional()
  @IsEnum(WorkflowStatus)
  status?: WorkflowStatus;
}

export class ExecutionQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  workflowId?: string;

  @ApiPropertyOptional({ enum: ExecutionStatus })
  @IsOptional()
  @IsEnum(ExecutionStatus)
  status?: ExecutionStatus;
}

export class TriggerWorkflowDto {
  @ApiProperty({ example: 'Lead' })
  @IsString()
  entityType: string;

  @ApiProperty()
  @IsString()
  entityId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;
}
