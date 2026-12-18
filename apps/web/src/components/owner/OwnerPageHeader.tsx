import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { useTenantTheme } from '@/lib/tenantTheme';

interface OwnerPageHeaderProps {
  title: string;
  description: string;
  icon: ReactNode;
  badgeText?: string;
  actions?: ReactNode;
}

/**
 * Shared elevated header band used across Owner Panel modules for cohesive
 * MasterDesk Orange + Navy Blue branding, hierarchy, and responsive wrapping.
 */
export function OwnerPageHeader({
  title,
  description,
  icon,
  badgeText,
  actions,
}: OwnerPageHeaderProps) {
  const theme = useTenantTheme();

  return (
    <div className="min-w-0 max-w-full rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs sm:p-5">
      <div className="flex min-w-0 flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
            style={{ background: theme.gradient }}
          >
            {icon}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{title}</h1>
              {badgeText && (
                <Badge
                  variant="outline"
                  className="text-[11px] font-semibold"
                  style={{
                    backgroundColor: theme.primarySoft,
                    borderColor: theme.primaryBorder,
                    color: theme.primary,
                  }}
                >
                  {badgeText}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-sm text-slate-500">{description}</p>
          </div>
        </div>

        {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
