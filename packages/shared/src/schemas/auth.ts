import { z } from 'zod';
import { APP_ROLES } from '../constants.js';

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one number');

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

export const verifyLoginOtpSchema = z.object({
  challengeToken: z.string().trim().min(20, 'Invalid OTP challenge token'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification OTP sent to your email'),
});

export const resendLoginOtpSchema = z.object({
  challengeToken: z.string().trim().min(20, 'Invalid OTP challenge token'),
});

export const activateAccountSchema = z.object({
  token: z.string().trim().min(20, 'Invalid activation token'),
  password: passwordSchema,
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20, 'Invalid reset token'),
  password: passwordSchema,
});

export const startInspectionSchema = z.object({
  tenantId: z.string().uuid('Valid tenant ID is required'),
});

export const authUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  role: z.enum(APP_ROLES),
  tenantId: z.string().uuid().nullable(),
  tenantName: z.string().nullable(),
  subdomainSlug: z.string().nullable(),
  inspection: z
    .object({
      tenantId: z.string().uuid(),
      tenantName: z.string(),
      subdomainSlug: z.string(),
      readOnly: z.literal(true),
    })
    .nullable(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type VerifyLoginOtpInput = z.infer<typeof verifyLoginOtpSchema>;
export type ResendLoginOtpInput = z.infer<typeof resendLoginOtpSchema>;
export type ActivateAccountInput = z.infer<typeof activateAccountSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type StartInspectionInput = z.infer<typeof startInspectionSchema>;
export type AuthUser = z.infer<typeof authUserSchema>;
