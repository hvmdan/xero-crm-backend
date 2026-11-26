import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '@/common/dto/pagination.dto';

export class StageInputDto {
  @ApiProperty()
  @IsString()
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  probability?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  color?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isClosed?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isWon?: boolean;
}

export class CreatePipelineDto {
  @ApiProperty()
  @IsString()
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ type: [StageInputDto] })
  @IsOptional()
  @IsArray()
  stages?: StageInputDto[];
}

export class UpdatePipelineDto extends PartialType(CreatePipelineDto) {}

export class CreateStageDto extends StageInputDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}

export class UpdateStageDto extends PartialType(CreateStageDto) {}

export class ReorderStagesDto {
  @ApiProperty({ type: [String], description: 'Stage ids in the desired order.' })
  @IsArray()
  @IsString({ each: true })
  stageIds: string[];
}

export class PipelineQueryDto extends PaginationQueryDto {}
