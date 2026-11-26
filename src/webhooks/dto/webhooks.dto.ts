import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';
import { DeliveryStatus, WebhookStatus } from '@prisma/client';
import { PaginationQueryDto } from '@/common/dto/pagination.dto';
import { IsPublicWebhookUrl } from './webhook-url.validator';

export class CreateWebhookDto {
  @ApiProperty()
  @IsString()
  @MaxLength(120)
  name: string;

  @ApiProperty({ example: 'https://example.com/crm-webhook' })
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true, disallow_auth: true },
    { message: 'url must be an http(s) URL without embedded credentials.' },
  )
  @IsPublicWebhookUrl()
  url: string;

  @ApiProperty({ type: [String], example: ['lead.created', 'deal.won'] })
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  events: string[];

  @ApiPropertyOptional({ description: 'Optional signing secret (>=32 chars); generated when omitted.' })
  @IsOptional()
  @IsString()
  @MinLength(32)
  @MaxLength(256)
  secret?: string;
}

export class UpdateWebhookDto extends PartialType(CreateWebhookDto) {
  @ApiPropertyOptional({ enum: WebhookStatus })
  @IsOptional()
  @IsEnum(WebhookStatus)
  status?: WebhookStatus;
}

export class WebhookQueryDto extends PaginationQueryDto {}
export class DeliveryQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  webhookId?: string;

  @ApiPropertyOptional({ enum: DeliveryStatus })
  @IsOptional()
  @IsEnum(DeliveryStatus)
  status?: DeliveryStatus;
}
