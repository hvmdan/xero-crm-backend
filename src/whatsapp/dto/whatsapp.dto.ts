import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '@/common/dto/pagination.dto';

export class SendWhatsAppDto {
  @ApiProperty({ example: '+15551234567' })
  @IsString()
  to: string;

  @ApiPropertyOptional({ description: 'Approved WhatsApp template name.' })
  @IsOptional()
  @IsString()
  templateName?: string;

  @ApiProperty({ description: 'Message payload. For templates: { name, language, components }.' })
  @IsObject()
  content: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerId?: string;
}

export class WhatsAppQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  to?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerId?: string;
}

export class WhatsAppStatusDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  providerMessageId?: string;

  @ApiProperty()
  @IsString()
  status: string;
}
