import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '@/common/dto/pagination.dto';

export class UploadFileDto {
  @ApiProperty({ enum: ['customer', 'contact', 'lead', 'deal'] })
  @IsIn(['customer', 'contact', 'lead', 'deal'])
  entityType: 'customer' | 'contact' | 'lead' | 'deal';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  entityId?: string;
}

export class FileQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  entityType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  entityId?: string;
}
