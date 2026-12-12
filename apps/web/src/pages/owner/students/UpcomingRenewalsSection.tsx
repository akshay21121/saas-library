import type { RenewalListFilter } from '@librarypilot/shared';
import { useQuery } from '@tanstack/react-query';
import { Eye, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
          <Card>
            <CardContent className="py-3">
              <p className="text-xs text-muted-foreground">Expiring Within 7 Days</p>
              <p className="text-xl font-bold">{counts.expiring7Days}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-3">
              <p className="text-xs text-muted-foreground">Expiring Today</p>
              <p className="text-xl font-bold text-amber-600">{counts.expiringToday}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-3">
              <p className="text-xs text-muted-foreground">Already Expired</p>
              <p className="text-xl font-bold text-rose-600">{counts.expired}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-3">
              <p className="text-xs text-muted-foreground">Renewed History</p>
              <p className="text-xl font-bold text-emerald-600">{counts.renewed}</p>
            </CardContent>
          </Card>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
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
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Search renewals"
              placeholder="Search student, mobile, seat..."
              className="pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter renewals by shift"
            className="h-9 rounded-md border bg-background px-3 text-sm"
            value={shiftId}
            onChange={(e) => setShiftId(e.target.value)}
          >
            <option value="">All Shifts</option>
            {(data?.shifts ?? []).map((sh) => (
              <option key={sh.id} value={sh.id}>
                {sh.shortLabel} — {sh.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {renewalsQuery.isLoading ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Loading upcoming membership renewals...
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            No memberships match this renewal filter.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-slate-50 text-[11px] uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Seat &amp; Shift</th>
                    <th className="px-4 py-2.5">Current Period</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Monthly Fee</th>
                    <th className="px-4 py-2.5">Pending Dues</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y bg-white">
                  {items.map((item) => (
                    <tr key={item.admissionId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{item.studentName}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {item.studentMobile} • {item.admissionNo}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        {item.seatNumber ? (
                          <div>
                            <span className="font-medium">Seat #{item.seatNumber}</span>
                            {item.shiftName && (
                              <p className="text-[11px] text-muted-foreground">
                                {item.shiftShortLabel} — {item.shiftName}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <p>{item.startDate || '—'}</p>
                        <p className="text-[11px] text-muted-foreground">
                          to {item.endDate || 'Open'}
                        </p>
                      </td>
                      <td className="px-4 py-3">{renderDaysBadge(item)}</td>
                      <td className="px-4 py-3 font-medium">
                        {currency} {item.currentMonthlyFee.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            item.pendingBalance > 0
                              ? 'font-semibold text-rose-600'
                              : 'text-muted-foreground'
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
          </CardContent>
        </Card>
      )}
    </div>
  );
}
