import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class SendEmailDto {
  @ApiProperty({ example: 'client@example.com' })
  @IsEmail()
  to: string;

  @ApiPropertyOptional()
  @IsEmail()
  @IsOptional()
  cc?: string;

  @ApiProperty({ example: 'Welcome aboard' })
  @IsString()
  @MaxLength(300)
  subject: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  html?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  text?: string;

  @ApiPropertyOptional({ description: 'Template slug; html/text are ignored when provided.' })
  @IsString()
  @IsOptional()
  templateSlug?: string;

  @ApiPropertyOptional({ description: 'Links the message to a customer so it appears in their history.' })
  @IsOptional()
  @IsString()
  customerId?: string;

  @ApiPropertyOptional({ description: 'Variables for template interpolation.' })
  @IsObject()
  @IsOptional()
  variables?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsArray()
  @IsOptional()
  metadata?: unknown[];
}

export class CreateEmailTemplateDto {
  @ApiProperty()
  @IsString()
  name: string;

  @ApiProperty({ example: 'welcome-email' })
  @IsString()
  slug: string;

  @ApiProperty()
  @IsString()
  subject: string;

  @ApiProperty()
  @IsString()
  html: string;

  @ApiPropertyOptional({ description: 'Names of variables accepted by this template.' })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  variables?: string[];

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class UpdateEmailTemplateDto extends PartialType(CreateEmailTemplateDto) {}

export class EmailProviderStatusDto {
  @ApiProperty({ description: 'Tenant that owns the message; prevents cross-tenant status updates.' })
  @IsString()
  tenantId: string;

  @ApiProperty()
  @IsString()
  providerMessageId: string;

  @ApiProperty({ enum: ['QUEUED', 'SENT', 'DELIVERED', 'BOUNCED', 'FAILED'] })
  @IsString()
  status: string;
}
