import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
};

interface ModalShellProps {
  children: ReactNode;
  onClose?: () => void;
  size?: ModalSize;
  ariaLabel?: string;
  className?: string;
  accentBar?: boolean;
}

/**
 * Shared SaaS modal dialog wrapper with blurred backdrop, top MasterDesk accent strip,
 * Escape-to-close keyboard handling, and constrained responsive scrolling.
 */
export function ModalShell({
  children,
  onClose,
  size = 'lg',
  ariaLabel,
  className,
  accentBar = true,
}: ModalShellProps) {
  useEffect(() => {
    if (!onClose) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[2px] sm:p-4"
      onMouseDown={(e) => {
        if (onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        className={cn(
          'md-modal-enter relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-slate-900 shadow-[0_24px_60px_-15px_rgba(11,40,68,0.35)]',
          SIZE_CLASSES[size],
          className,
        )}
      >
        {accentBar && (
          <div
            className="h-1.5 w-full shrink-0"
            style={{
              background:
                'linear-gradient(90deg, var(--tenant-primary, #123B60) 0%, var(--tenant-secondary-blue, #2563EB) 55%, var(--tenant-accent, #F28C28) 100%)',
            }}
          />
        )}
        {children}
      </div>
    </div>
  );
}

interface ModalHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
}

export function ModalHeader({
  title,
  description,
  icon,
  onClose,
  closeLabel = 'Close modal',
}: ModalHeaderProps) {
  return (
    <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200/80 bg-gradient-to-r from-slate-50/90 via-white to-orange-50/30 px-5 py-4 sm:px-6">
      <div className="flex min-w-0 items-start gap-3">
        {icon && (
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
            style={{
              background:
                'linear-gradient(135deg, var(--tenant-primary, #123B60) 0%, var(--tenant-accent, #F28C28) 100%)',
            }}
          >
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold tracking-tight text-slate-900 sm:text-lg">
            {title}
          </h2>
          {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
        </div>
      </div>
      {onClose && (
        <button
          type="button"
          aria-label={closeLabel}
          onClick={onClose}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-slate-400 transition hover:border-slate-200 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function ModalBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex-1 space-y-4 overflow-y-auto p-5 sm:p-6', className)}>{children}</div>;
}

export function ModalFooter({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 bg-slate-50/90 px-5 py-3.5 sm:px-6',
        className,
      )}
    >
      {children}
    </div>
  );
}
