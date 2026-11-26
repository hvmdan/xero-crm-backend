import { SetMetadata } from '@nestjs/common';

/**
 * Marks self-service endpoints that an authenticated but unverified user may
 * call (verification resend, logout, read-only profile). All other protected
 * endpoints require a verified email via EmailVerificationGuard.
 */
export const ALLOW_UNVERIFIED_KEY = 'allowUnverified';
export const AllowUnverified = () => SetMetadata(ALLOW_UNVERIFIED_KEY, true);
