import type { RenewalListFilter } from '@librarypilot/shared';
import { useQuery } from '@tanstack/react-query';
import { Bell, Clock, Eye, RefreshCw, Search, Users } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState, LoadingState, StatCard } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  fetchUpcomingRenewalsApi,
  type UpcomingRenewalItemDto,
} from '@/lib/studentsAttendanceApi';

const FILTER_TABS: Array<{ value: RenewalListFilter; label: string }> = [
  { value: 'all', label: 'All Renewals' },
  { value: 'expiring_soon', label: 'Expiring Soon' },
  { value: 'expiring_today', label: 'Expiring Today' },
  { value: 'expired', label: 'Expired' },
  { value: 'renewed', label: 'Renewed' },
];

interface Props {
  isReadOnly: boolean;
  onRenewClick: (item: UpcomingRenewalItemDto) => void;
  onViewProfile: (studentId: string) => void;
}

export function UpcomingRenewalsSection({
  isReadOnly,
  onRenewClick,
  onViewProfile,
}: Props) {
  const [filter, setFilter] = useState<RenewalListFilter>('all');
  const [search, setSearch] = useState('');
  const [shiftId, setShiftId] = useState('');

  const renewalsQuery = useQuery({
    queryKey: ['owner-renewals', filter, search, shiftId],
    queryFn: () =>
      fetchUpcomingRenewalsApi({
        filter,
        search: search || undefined,
        shiftId: shiftId || undefined,
      }),
  });

  const data = renewalsQuery.data;
  const items = data?.items ?? [];
  const currency = data?.currency ?? 'INR';
  const counts = data?.counts;

  function renderDaysBadge(item: UpcomingRenewalItemDto) {
    if (item.daysRemaining === null) {
      return <Badge variant="outline">Open Ended</Badge>;
    }
    if (item.daysRemaining < 0) {
      return (
        <Badge variant="warning">
          Expired {Math.abs(item.daysRemaining)}d ago
        </Badge>
      );
    }
    if (item.daysRemaining === 0) {
      return <Badge variant="warning">Expires Today</Badge>;
    }
    if (item.daysRemaining <= 3) {
      return <Badge variant="warning">In {item.daysRemaining}d</Badge>;
    }
    if (item.daysRemaining <= 7) {
      return <Badge variant="default">In {item.daysRemaining}d</Badge>;
    }
    return <Badge variant="success">Active ({item.daysRemaining}d left)</Badge>;
  }

  return (
    <div className="space-y-4">
      {counts && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Expiring Within 7 Days"
            value={counts.expiring7Days}
            accent="navy"
            icon={<Clock className="h-4 w-4" />}
          />
          <StatCard
            label="Expiring Today"
            value={counts.expiringToday}
            accent="orange"
            icon={<Bell className="h-4 w-4" />}
          />
          <StatCard
            label="Already Expired"
            value={counts.expired}
            accent="rose"
            icon={<Users className="h-4 w-4" />}
          />
          <StatCard
            label="Renewed History"
            value={counts.renewed}
            accent="emerald"
            icon={<RefreshCw className="h-4 w-4" />}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap gap-1.5">
          {FILTER_TABS.map((t) => (
            <Button
              key={t.value}
              type="button"
              size="sm"
              variant={filter === t.value ? 'default' : 'outline'}
              onClick={() => setFilter(t.value)}
            >
              {t.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              aria-label="Search renewals"
              placeholder="Search student, mobile, seat..."
              className="pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            aria-label="Filter renewals by shift"
            className="w-44"
            value={shiftId}
            onChange={(e) => setShiftId(e.target.value)}
          >
            <option value="">All Shifts</option>
            {(data?.shifts ?? []).map((sh) => (
              <option key={sh.id} value={sh.id}>
                {sh.shortLabel} — {sh.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {renewalsQuery.isLoading ? (
        <LoadingState message="Loading upcoming membership renewals..." />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<RefreshCw className="h-5 w-5" />}
          title="No memberships match this renewal filter"
          description="Try switching filter tabs or clearing your shift/search filter."
        />
      ) : (
        <div className="md-table-wrap shadow-xs">
          <table className="md-table text-xs">
            <thead>
              <tr>
                <th>Student</th>
                <th>Seat &amp; Shift</th>
                <th>Current Period</th>
                <th>Status</th>
                <th>Monthly Fee</th>
                <th>Pending Dues</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.admissionId}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{item.studentName}</p>
                    <p className="text-[11px] text-slate-500">
                      {item.studentMobile} • {item.admissionNo}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {item.seatNumber ? (
                      <div>
                        <span className="font-semibold text-[#123B60]">Seat #{item.seatNumber}</span>
                        {item.shiftName && (
                          <p className="text-[11px] text-slate-500">
                            {item.shiftShortLabel} — {item.shiftName}
                          </p>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-400">Unassigned</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    <p>{item.startDate || '—'}</p>
                    <p className="text-[11px] text-slate-500">to {item.endDate || 'Open'}</p>
                  </td>
                  <td className="px-4 py-3">{renderDaysBadge(item)}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    {currency} {item.currentMonthlyFee.toLocaleString('en-IN')}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        item.pendingBalance > 0
                          ? 'font-semibold text-rose-600'
                          : 'text-slate-400'
                      }
                    >
                      {currency} {item.pendingBalance.toLocaleString('en-IN')}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`View profile for ${item.studentName}`}
                        onClick={() => onViewProfile(item.studentId)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="orange"
                        disabled={isReadOnly}
                        onClick={() => onRenewClick(item)}
                        className="gap-1.5"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Renew Membership
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
