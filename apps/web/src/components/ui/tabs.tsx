import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface TabOption<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
}

interface SegmentedTabsProps<T extends string> {
  tabs: Array<TabOption<T>>;
  activeTab: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  useTabRole?: boolean;
  className?: string;
}

/**
 * Shared segmented pill tab bar with crisp active elevation.
 * Set `useTabRole` when WAI-ARIA `tablist` / `tab` roles are required.
 */
export function SegmentedTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  ariaLabel = 'Section tabs',
  useTabRole = false,
  className,
}: SegmentedTabsProps<T>) {
  return (
    <div
      role={useTabRole ? 'tablist' : undefined}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-slate-200/90 bg-slate-100/90 p-1 shadow-inner',
        className,
      )}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            type="button"
            role={useTabRole ? 'tab' : undefined}
            aria-selected={useTabRole ? active : undefined}
            aria-pressed={!useTabRole ? active : undefined}
            onClick={() => onChange(tab.id)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150',
              active
                ? 'bg-[#123B60] text-white shadow-sm'
                : 'text-slate-600 hover:bg-white/90 hover:text-slate-900',
            )}
            style={
              active
                ? {
                    backgroundColor: 'var(--tenant-primary, #123B60)',
                    color: '#ffffff',
                  }
                : undefined
            }
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.2 text-[10px] font-bold',
                  active ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700',
                )}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
