import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

export class RegisterDto {
  @ApiProperty({ example: 'Acme Inc.' })
  @IsString()
  @MaxLength(150)
  tenantName: string;

  @ApiPropertyOptional({ example: 'acme' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9-]+$/)
  tenantSlug?: string;

  @ApiProperty({ example: 'admin@acme.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'Str0ngPass!' })
  @IsString()
  @MinLength(8)
  @Matches(PASSWORD_RULE, {
    message: 'password must contain upper and lower case letters and a number',
  })
  password: string;

  @ApiProperty()
  @IsString()
  @MaxLength(80)
  firstName: string;

  @ApiProperty()
  @IsString()
  @MaxLength(80)
  lastName: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;
}

export class LoginDto {
  @ApiProperty({ example: 'admin@acme.com' })
  @IsEmail()
  email: string;

  @ApiPropertyOptional({ description: 'Tenant slug. Required when the email exists in multiple tenants.' })
  @IsOptional()
  @IsString()
  tenantSlug?: string;

  @ApiProperty()
  @IsString()
  password: string;

  @ApiPropertyOptional({ description: '6-digit TOTP code when 2FA is enabled' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/)
  totpCode?: string;

  @ApiPropertyOptional({ description: 'Single-use recovery code (alternative to TOTP)' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-F0-9]{5}(-[A-F0-9]{5}){3}$/i)
  recoveryCode?: string;
}

export class RefreshDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  refreshToken: string;
}

export class LogoutDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  currentPassword: string;

  @ApiProperty()
  @IsString()
  @MinLength(8)
  @Matches(PASSWORD_RULE)
  newPassword: string;
}

export class ForgotPasswordDto {
  @ApiProperty()
  @IsEmail()
  email: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  tenantSlug?: string;
}

export class ResetPasswordDto {
  @ApiProperty()
  @IsString()
  token: string;

  @ApiProperty()
  @IsString()
  @MinLength(8)
  @Matches(PASSWORD_RULE)
  newPassword: string;
}

export class VerifyEmailDto {
  @ApiProperty()
  @IsString()
  token: string;
}

export class VerifyTwoFactorDto {
  @ApiProperty()
  @IsString()
  @Matches(/^\d{6}$/)
  code: string;
}

export class DisableTwoFactorDto {
  @ApiProperty()
  @IsString()
  password: string;

  @ApiProperty()
  @IsString()
  @Matches(/^\d{6}$/)
  code: string;
}

export class RegenerateRecoveryCodesDto {
  @ApiProperty()
  @IsString()
  password: string;

  @ApiProperty({ description: 'A valid current 6-digit TOTP code' })
  @IsString()
  @Matches(/^\d{6}$/)
  code: string;
}
