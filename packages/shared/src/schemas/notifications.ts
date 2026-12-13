import { z } from 'zod';

export const NOTIFICATION_CATEGORIES = [
  'FEE',
  'MEMBERSHIP',
  'COMBINED_STUDENT',
  'SUBSCRIPTION',
  'WHATSAPP',
  'EMAIL',
  'SYSTEM',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_EVENT_TYPES = [
  'STUDENT_FEE_DUE',
  'STUDENT_FEE_OVERDUE',
  'STUDENT_MEMBERSHIP_EXPIRING_SOON',
  'STUDENT_MEMBERSHIP_EXPIRED',
  'STUDENT_COMBINED_ALERT',
  'WHATSAPP_REMINDER_SENT',
  'WHATSAPP_REMINDER_FAILED',
  'WHATSAPP_WELCOME_OPENED',
  'WHATSAPP_WELCOME_SENT',
  'WHATSAPP_WELCOME_FAILED',
  'WHATSAPP_RECEIPT_OPENED',
  'WHATSAPP_RECEIPT_SENT',
  'WHATSAPP_RECEIPT_FAILED',
  'WHATSAPP_BROADCAST_OPENED',
  'WHATSAPP_BROADCAST_SENT',
  'WHATSAPP_BROADCAST_FAILED',
  'EMAIL_REMINDER_SENT',
  'EMAIL_REMINDER_FAILED',
  'OWNER_SUBSCRIPTION_EXPIRING_SOON',
  'OWNER_SUBSCRIPTION_EXPIRED',
] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

export const WHATSAPP_CHANNEL_STATUSES = [
  'NOT_SENT',
  'PENDING',
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
  'MANUALLY_OPENED',
  'NOT_CONFIGURED',
] as const;
export type WhatsappChannelStatus = (typeof WHATSAPP_CHANNEL_STATUSES)[number];

export const EMAIL_CHANNEL_STATUSES = [
  'QUEUED',
  'PROVIDER_ACCEPTED',
  'DELIVERED',
  'FAILED',
  'SKIPPED_NO_EMAIL',
  'SKIPPED_DISABLED',
  'NOT_SENT',
] as const;
export type EmailChannelStatus = (typeof EMAIL_CHANNEL_STATUSES)[number];

export const NOTIFICATION_FILTERS = [
  'all',
  'unread',
  'fee',
  'membership',
  'subscription',
  'email',
  'whatsapp',
  'failed',
] as const;
export type NotificationFilter = (typeof NOTIFICATION_FILTERS)[number];

export const membershipExpiryScheduleSchema = z.object({
  before7Enabled: z.boolean().default(true),
  before3Enabled: z.boolean().default(true),
  before1Enabled: z.boolean().default(true),
  onExpiryEnabled: z.boolean().default(true),
  afterExpiryEnabled: z.boolean().default(true),
  afterExpiryDays: z.coerce.number().int().min(1).max(30).default(3),
});

export type MembershipExpirySchedule = z.infer<typeof membershipExpiryScheduleSchema>;

export const DEFAULT_MEMBERSHIP_EXPIRY_SCHEDULE: MembershipExpirySchedule = {
  before7Enabled: true,
  before3Enabled: true,
  before1Enabled: true,
  onExpiryEnabled: true,
  afterExpiryEnabled: true,
  afterExpiryDays: 3,
};

export const updateNotificationPreferencesSchema = z.object({
  studentEmailNotificationsEnabled: z.boolean().optional(),
  membershipExpirySchedule: membershipExpiryScheduleSchema.optional(),
});

export type UpdateNotificationPreferencesInput = z.infer<
  typeof updateNotificationPreferencesSchema
>;

export const listNotificationsQuerySchema = z.object({
  filter: z.enum(NOTIFICATION_FILTERS).optional().default('all'),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

export const markManualWhatsappOpenedSchema = z.object({
  studentId: z.string().uuid(),
  invoiceId: z.string().uuid().optional(),
  admissionId: z.string().uuid().optional(),
  paymentId: z.string().uuid().optional(),
  notificationId: z.string().uuid().optional(),
  messageCategory: z.enum(['FEE_REMINDER', 'ADMISSION_WELCOME', 'PAYMENT_RECEIPT']).optional(),
});

export type MarkManualWhatsappOpenedInput = z.infer<typeof markManualWhatsappOpenedSchema>;
