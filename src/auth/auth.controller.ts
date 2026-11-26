import { Body, Controller, Get, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { Public } from '@/common/decorators/public.decorator';
import { CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { AllowUnverified } from '@/common/decorators/allow-unverified.decorator';
import { PaginationQueryDto } from '@/common/dto/pagination.dto';
import { Query } from '@nestjs/common';
import { AuthService } from './auth.service';
import {
  ChangePasswordDto,
  DisableTwoFactorDto,
  ForgotPasswordDto,
  LoginDto,
  LogoutDto,
  RefreshDto,
  RegenerateRecoveryCodesDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
  VerifyTwoFactorDto,
} from './dto/auth.dto';

@ApiTags('Authentication')
@ApiBearerAuth()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private context(request: Request) {
    return {
      ip: request.ip,
      userAgent: request.headers['user-agent'],
    };
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Register a new tenant and administrator account' })
  register(@Body() dto: RegisterDto, @Req() request: Request) {
    return this.authService.register(dto, this.context(request).ip, this.context(request).userAgent);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Public()
  @Post('login')
  @ApiOperation({ summary: 'Log in with email/password (and TOTP when enabled)' })
  login(@Body() dto: LoginDto, @Req() request: Request) {
    return this.authService.login(dto, this.context(request).ip, this.context(request).userAgent);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Public()
  @Post('refresh')
  @ApiOperation({ summary: 'Rotate a refresh token for a new token pair' })
  refresh(@Body() dto: RefreshDto, @Req() request: Request) {
    return this.authService.refresh(dto, this.context(request).ip, this.context(request).userAgent);
  }

  @Post('logout')
  @AllowUnverified()
  @ApiOperation({ summary: 'Revoke the current refresh token/session' })
  logout(
    @TenantId() tenantId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('sessionId') sessionId: string,
    @Body() dto: LogoutDto,
  ) {
    return this.authService.logout(tenantId, userId, sessionId, dto.refreshToken);
  }

  @Post('logout-all')
  @AllowUnverified()
  @ApiOperation({ summary: 'Revoke every session and refresh token for the current user' })
  logoutAll(@TenantId() tenantId: string, @CurrentUser('id') userId: string) {
    return this.authService.logoutAll(tenantId, userId);
  }

  @Get('profile')
  @AllowUnverified()
  @ApiOperation({ summary: 'Get the current user profile with roles and permissions' })
  profile(@TenantId() tenantId: string, @CurrentUser('id') userId: string) {
    return this.authService.profile(tenantId, userId);
  }

  @Patch('password')
  @AllowUnverified()
  @ApiOperation({ summary: 'Change the current password; revokes all sessions' })
  changePassword(
    @TenantId() tenantId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(tenantId, userId, dto);
  }

  @Get('sessions')
  @AllowUnverified()
  @ApiOperation({ summary: 'List active sessions' })
  sessions(
    @TenantId() tenantId: string,
    @CurrentUser('id') userId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.authService.sessions(tenantId, userId, query);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Public()
  @Post('forgot-password')
  @ApiOperation({ summary: 'Request a password reset link' })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Public()
  @Post('reset-password')
  @ApiOperation({ summary: 'Reset a password using a valid token' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Public()
  @Post('verify-email')
  @ApiOperation({ summary: 'Verify an email address using a valid token' })
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.authService.verifyEmail(dto);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('resend-verification')
  @AllowUnverified()
  @ApiOperation({ summary: 'Resend the verification email' })
  resendVerification(@TenantId() tenantId: string, @CurrentUser('id') userId: string) {
    return this.authService.resendVerification(tenantId, userId);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('2fa/enable')
  @ApiOperation({ summary: 'Generate a TOTP secret and otpauth URI' })
  enableTwoFactor(@TenantId() tenantId: string, @CurrentUser('id') userId: string) {
    return this.authService.enableTwoFactor(tenantId, userId);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('2fa/verify')
  @ApiOperation({ summary: 'Confirm a TOTP code and enable two-factor authentication' })
  verifyTwoFactor(
    @TenantId() tenantId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: VerifyTwoFactorDto,
  ) {
    return this.authService.verifyTwoFactor(tenantId, userId, dto.code);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('2fa/disable')
  @ApiOperation({ summary: 'Disable two-factor authentication' })
  disableTwoFactor(
    @TenantId() tenantId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: DisableTwoFactorDto,
  ) {
    return this.authService.disableTwoFactor(tenantId, userId, dto);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('2fa/recovery-codes/regenerate')
  @ApiOperation({ summary: 'Regenerate single-use recovery codes (invalidates all previous codes)' })
  regenerateRecoveryCodes(
    @TenantId() tenantId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: RegenerateRecoveryCodesDto,
  ) {
    return this.authService.regenerateRecoveryCodes(tenantId, userId, dto.password, dto.code);
  }
}
