import { Badge } from '@/components/ui/badge';

export function formatWhatsappStatusLabel(status?: string | null): string {
  switch (status) {
    case 'READ':
      return 'Read';
    case 'DELIVERED':
      return 'Delivered';
    case 'SENT':
      return 'Sent';
    case 'PENDING':
    case 'QUEUED':
      return 'Pending';
    case 'FAILED':
      return 'Failed';
    case 'MANUALLY_OPENED':
      return 'Manually Opened';
    case 'NOT_CONFIGURED':
      return 'Not Configured';
    case 'NOT_SENT':
    default:
      return 'Not Sent';
  }
}

export function formatEmailStatusLabel(status?: string | null): string {
  switch (status) {
    case 'DELIVERED':
      return 'Delivered';
    case 'PROVIDER_ACCEPTED':
    case 'SENT':
      return 'Sent (Accepted)';
    case 'QUEUED':
      return 'Queued';
    case 'FAILED':
      return 'Failed';
    case 'SKIPPED_NO_EMAIL':
      return 'Skipped — No Email';
    case 'SKIPPED_DISABLED':
      return 'Skipped — Notifications Disabled';
    case 'NOT_SENT':
    default:
      return 'Not Sent';
  }
}

export function formatCategoryBadge(category?: string | null): {
  label: string;
  variant: 'default' | 'secondary' | 'outline' | 'success' | 'warning';
} {
  switch (category) {
    case 'COMBINED_STUDENT':
      return { label: 'Fee & Membership', variant: 'warning' };
    case 'FEE':
      return { label: 'Fee Alert', variant: 'warning' };
    case 'MEMBERSHIP':
      return { label: 'Membership Alert', variant: 'default' };
    case 'SUBSCRIPTION':
      return { label: 'SaaS Subscription', variant: 'warning' };
    case 'WHATSAPP':
      return { label: 'WhatsApp', variant: 'secondary' };
    case 'EMAIL':
      return { label: 'Email', variant: 'secondary' };
    default:
      return { label: 'System Alert', variant: 'outline' };
  }
}

export function ChannelStatusBadge({
  channel,
  status,
}: {
  channel: 'whatsapp' | 'email';
  status: string;
}) {
  const label =
    channel === 'whatsapp'
      ? `WhatsApp: ${formatWhatsappStatusLabel(status)}`
      : `Email: ${formatEmailStatusLabel(status)}`;

  const variant: 'default' | 'secondary' | 'outline' | 'success' | 'warning' =
    status === 'FAILED'
      ? 'warning'
      : status === 'DELIVERED' || status === 'READ' || status === 'SENT' || status === 'PROVIDER_ACCEPTED'
        ? 'success'
        : status === 'MANUALLY_OPENED'
          ? 'secondary'
          : 'outline';

  return <Badge variant={variant}>{label}</Badge>;
}
