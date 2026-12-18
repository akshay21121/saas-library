import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type AlertTone = 'success' | 'warning' | 'error' | 'info';

const TONE_CLASSES: Record<AlertTone, string> = {
  success: 'border-emerald-200 bg-emerald-50/95 text-emerald-900',
  warning: 'border-amber-300 bg-amber-50/95 text-amber-950',
  error: 'border-rose-200 bg-rose-50/95 text-rose-900',
  info: 'border-blue-200 bg-blue-50/95 text-blue-950',
};

const TONE_ICONS: Record<AlertTone, ReactNode> = {
  success: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />,
  warning: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />,
  error: <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />,
  info: <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />,
};

export function AlertBanner({
  tone = 'info',
  children,
  onDismiss,
  actions,
  className,
}: {
  tone?: AlertTone;
  children: ReactNode;
  onDismiss?: () => void;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xs',
        TONE_CLASSES[tone],
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        {TONE_ICONS[tone]}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      {(actions || onDismiss) && (
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notice"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg opacity-70 transition hover:bg-black/5 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type StatAccent = 'navy' | 'blue' | 'orange' | 'emerald' | 'amber' | 'rose' | 'violet';

const ACCENT_STYLES: Record<StatAccent, { bar: string; iconBg: string; valueText: string }> = {
  navy: {
    bar: 'bg-[#123B60]',
    iconBg: 'bg-[#123B60]/10 text-[#123B60]',
    valueText: 'text-[#123B60]',
  },
  blue: {
    bar: 'bg-blue-600',
    iconBg: 'bg-blue-50 text-blue-600',
    valueText: 'text-slate-900',
  },
  orange: {
    bar: 'bg-[#F28C28]',
    iconBg: 'bg-orange-50 text-[#D97706]',
    valueText: 'text-slate-900',
  },
  emerald: {
    bar: 'bg-emerald-500',
    iconBg: 'bg-emerald-50 text-emerald-600',
    valueText: 'text-emerald-700',
  },
  amber: {
    bar: 'bg-amber-500',
    iconBg: 'bg-amber-50 text-amber-600',
    valueText: 'text-amber-700',
  },
  rose: {
    bar: 'bg-rose-500',
    iconBg: 'bg-rose-50 text-rose-600',
    valueText: 'text-rose-700',
  },
  violet: {
    bar: 'bg-violet-500',
    iconBg: 'bg-violet-50 text-violet-600',
    valueText: 'text-violet-800',
  },
};

export function StatCard({
  label,
  value,
  hint,
  icon,
  accent = 'navy',
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  accent?: StatAccent;
  className?: string;
}) {
  const styles = ACCENT_STYLES[accent];
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_3px_14px_-4px_rgba(18,59,96,0.08)] transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md',
        className,
      )}
    >
      <div className={cn('h-1 w-full', styles.bar)} />
      <div className="p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-500">{label}</span>
          {icon && (
            <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', styles.iconBg)}>
              {icon}
            </span>
          )}
        </div>
        <div className={cn('font-display mt-2 text-2xl font-bold tracking-tight', styles.valueText)}>
          {value}
        </div>
        {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
      </div>
    </div>
  );
}

export function LoadingState({ message = 'Loading...' }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white/90 px-6 py-12 text-center shadow-2xs">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
      <p className="text-sm font-medium text-slate-600">{message}</p>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300/90 bg-white/75 px-6 py-12 text-center',
        className,
      )}
    >
      {icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
          {icon}
        </div>
      )}
      <p className="font-display text-sm font-semibold text-slate-900">{title}</p>
      {description && <p className="mt-1 max-w-md text-xs text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
