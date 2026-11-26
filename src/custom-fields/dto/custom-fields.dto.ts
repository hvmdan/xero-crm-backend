import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsDefined,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CustomFieldEntity, CustomFieldType } from '@prisma/client';
import { PaginationQueryDto } from '@/common/dto/pagination.dto';

export class CreateCustomFieldDto {
  @ApiProperty({ enum: CustomFieldEntity })
  @IsEnum(CustomFieldEntity)
  entity: CustomFieldEntity;

  @ApiProperty()
  @IsString()
  @MaxLength(80)
  name: string;

  @ApiProperty()
  @IsString()
  @MaxLength(120)
  label: string;

  @ApiProperty({ enum: CustomFieldType })
  @IsEnum(CustomFieldType)
  type: CustomFieldType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  options?: unknown[];

  @ApiPropertyOptional()
  @IsOptional()
  defaultValue?: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  position?: number;
}

export class UpdateCustomFieldDto extends PartialType(CreateCustomFieldDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class FieldValueDto {
  @ApiProperty()
  @IsString()
  fieldId: string;

  // Required so the global ValidationPipe whitelist keeps this property.
  @ApiProperty()
  @IsDefined()
  value: unknown;
}

export class SetValuesDto {
  @ApiProperty({ enum: CustomFieldEntity })
  @IsEnum(CustomFieldEntity)
  entity: CustomFieldEntity;

  @ApiProperty()
  @IsString()
  entityId: string;

  @ApiProperty({ type: [FieldValueDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FieldValueDto)
  values: FieldValueDto[];
}

export class CreateTagDto {
  @ApiProperty()
  @IsString()
  @MaxLength(80)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  color?: string;
}

export class UpdateTagDto extends PartialType(CreateTagDto) {}

export class CustomFieldQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: CustomFieldEntity })
  @IsOptional()
  @IsEnum(CustomFieldEntity)
  entity?: CustomFieldEntity;
}

export class UpdateSettingsDto {
  @ApiProperty()
  @IsObject()
  settings: Record<string, unknown>;
}
