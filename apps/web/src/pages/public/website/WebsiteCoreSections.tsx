import {
  Armchair,
  Bell,
  BookOpen,
  Building2,
  Car,
  CheckCircle2,
  Clock,
  Coffee,
  Droplets,
  Fingerprint,
  Lock,
  ShieldCheck,
  Snowflake,
  Users,
  VolumeX,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { PublicTenantSiteDto } from '@/lib/platformGrowthApi';
import type { PublicWebsiteTheme } from '@/lib/tenantTheme';

function resolveNoticeTone(badgeText?: string | null) {
  const lower = (badgeText ?? '').toLowerCase();
  if (lower.includes('urgent') || lower.includes('important') || lower.includes('alert')) {
    return { badge: 'bg-rose-100 text-rose-800 border-rose-200', dot: '#e11d48' };
  }
  if (lower.includes('exam') || lower.includes('batch') || lower.includes('admission')) {
    return { badge: 'bg-indigo-100 text-indigo-800 border-indigo-200', dot: '#4f46e5' };
  }
  if (lower.includes('offer') || lower.includes('discount') || lower.includes('special')) {
    return { badge: 'bg-emerald-100 text-emerald-800 border-emerald-200', dot: '#059669' };
  }
  return { badge: 'bg-amber-100 text-amber-900 border-amber-200', dot: '#d97706' };
}

function resolveFacilityVisual(label: string): { Icon: LucideIcon; tintBg: string; tintColor: string } {
  const lower = label.toLowerCase();
  if (lower.includes('wifi') || lower.includes('wi-fi') || lower.includes('internet')) {
    return { Icon: Wifi, tintBg: '#eff6ff', tintColor: '#2563eb' };
  }
  if (lower.includes('ac') || lower.includes('air') || lower.includes('cool')) {
    return { Icon: Snowflake, tintBg: '#ecfeff', tintColor: '#0891b2' };
  }
  if (lower.includes('cctv') || lower.includes('security') || lower.includes('camera')) {
    return { Icon: ShieldCheck, tintBg: '#eef2ff', tintColor: '#4f46e5' };
  }
  if (lower.includes('locker') || lower.includes('storage')) {
    return { Icon: Lock, tintBg: '#fdf4ff', tintColor: '#a21caf' };
  }
  if (lower.includes('water') || lower.includes('ro') || lower.includes('drink')) {
    return { Icon: Droplets, tintBg: '#f0fdfa', tintColor: '#0d9488' };
  }
  if (lower.includes('park')) {
    return { Icon: Car, tintBg: '#f8fafc', tintColor: '#475569' };
  }
  if (lower.includes('power') || lower.includes('backup') || lower.includes('charging')) {
    return { Icon: Zap, tintBg: '#fefce8', tintColor: '#ca8a04' };
  }
  if (lower.includes('coffee') || lower.includes('tea') || lower.includes('canteen')) {
    return { Icon: Coffee, tintBg: '#fff7ed', tintColor: '#c2410c' };
  }
  if (lower.includes('silent') || lower.includes('quiet') || lower.includes('peace')) {
    return { Icon: VolumeX, tintBg: '#f0fdf4', tintColor: '#15803d' };
  }
  if (lower.includes('bio') || lower.includes('attendance')) {
    return { Icon: Fingerprint, tintBg: '#faf5ff', tintColor: '#7e22ce' };
  }
  if (lower.includes('news') || lower.includes('magazine') || lower.includes('book')) {
    return { Icon: BookOpen, tintBg: '#fff1f2', tintColor: '#be123c' };
  }
  if (lower.includes('seat') || lower.includes('cabin') || lower.includes('chair') || lower.includes('desk')) {
    return { Icon: Armchair, tintBg: '#f0fdf4', tintColor: '#047857' };
  }
  return { Icon: CheckCircle2, tintBg: '#ecfdf5', tintColor: '#059669' };
}

export function WebsiteAnnouncementsSection({
  announcements,
  title,
  theme,
}: {
  announcements: NonNullable<PublicTenantSiteDto['announcements']>;
  title: string;
  theme: PublicWebsiteTheme;
}) {
  if (announcements.length === 0) return null;

  return (
    <section
      id="announcements"
      className="site-fade-up min-w-0 scroll-mt-20 rounded-2xl border p-4 shadow-sm sm:p-5"
      style={{
        background: `linear-gradient(135deg, ${theme.sectionSurfaceWarm} 0%, #ffffff 100%)`,
        borderColor: theme.accentBorder,
      }}
    >
      <div className="mb-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-xs"
            style={{ backgroundColor: theme.accentSoft, color: theme.primary }}
          >
            <Bell className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg">{title}</h2>
            <p className="text-xs text-slate-500">Latest updates & notices for students</p>
          </div>
        </div>
        <Badge variant="warning" className="hidden shrink-0 sm:inline-flex">
          {announcements.length} {announcements.length === 1 ? 'Notice' : 'Notices'}
        </Badge>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {announcements.map((a) => {
          const tone = resolveNoticeTone(a.badgeText);
          return (
            <div
              key={a.id}
              className="site-card-lift min-w-0 rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-xs"
              style={{ borderLeftWidth: '4px', borderLeftColor: tone.dot }}
            >
              <div className="flex flex-wrap items-center gap-2">
                {a.badgeText && (
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone.badge}`}
                  >
                    {a.badgeText}
                  </span>
                )}
                <span className="font-display break-words text-sm font-bold text-slate-900">
                  {a.title}
                </span>
              </div>
              <p className="mt-1.5 break-words text-xs leading-relaxed text-slate-600">{a.body}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function WebsiteStatsSection({
  stats,
  theme,
}: {
  stats: NonNullable<PublicTenantSiteDto['stats']>;
  theme: PublicWebsiteTheme;
}) {
  return (
    <section id="stats" className="site-fade-up min-w-0 scroll-mt-20">
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {/* Highlight gradient card */}
        <div
          className="site-card-lift relative overflow-hidden rounded-2xl p-4 shadow-md"
          style={{ background: theme.gradient, color: theme.gradientContrast }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-6 -right-6 h-20 w-20 rounded-full bg-white/15"
          />
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur-xs">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-2xl font-extrabold tabular-nums sm:text-3xl">
                {stats.totalSeats}
              </div>
              <div className="text-xs font-medium opacity-90">Total Study Seats</div>
            </div>
          </div>
        </div>

        <div
          className="site-card-lift relative overflow-hidden rounded-2xl border bg-white p-4 shadow-xs"
          style={{ borderColor: theme.primaryBorder }}
        >
          <div className="flex items-center gap-3.5">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: theme.primarySoft, color: theme.primary }}
            >
              <Clock className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-2xl font-extrabold tabular-nums text-slate-900 sm:text-3xl">
                {stats.totalShifts}
              </div>
              <div className="text-xs font-medium text-slate-500">Flexible Study Shifts</div>
            </div>
          </div>
        </div>

        <div
          className="site-card-lift relative overflow-hidden rounded-2xl border bg-white p-4 shadow-xs"
          style={{ borderColor: theme.accentBorder }}
        >
          <div className="flex items-center gap-3.5">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
            >
              <Users className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-2xl font-extrabold tabular-nums text-slate-900 sm:text-3xl">
                {stats.activeMembersCount}
              </div>
              <div className="text-xs font-medium text-slate-500">Active Members</div>
            </div>
          </div>
        </div>

        <div className="site-card-lift relative overflow-hidden rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/70 to-white p-4 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-2xl font-extrabold tabular-nums text-emerald-700 sm:text-3xl">
                {stats.openSlotsAcrossShifts}
              </div>
              <div className="text-xs font-medium text-emerald-800/80">Open Shift Slots</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function WebsiteAboutFacilitiesSection({
  library,
  website,
  aboutTitle,
  facilitiesTitle,
  showFacilities,
  theme,
}: {
  library: PublicTenantSiteDto['library'];
  website: PublicTenantSiteDto['website'];
  aboutTitle: string;
  facilitiesTitle: string;
  showFacilities: boolean;
  theme: PublicWebsiteTheme;
}) {
  const facilities = website?.facilities ?? [];

  return (
    <section id="about" className="site-fade-up min-w-0 scroll-mt-20">
      <div className={`grid gap-4 ${showFacilities ? 'lg:grid-cols-12' : ''}`}>
        <div
          className={`min-w-0 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 ${
            showFacilities ? 'lg:col-span-5' : ''
          }`}
        >
          <div
            className="mb-3 h-1 w-12 rounded-full"
            style={{ background: `linear-gradient(90deg, ${theme.primary}, ${theme.accent})` }}
          />
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            {aboutTitle}
          </h2>
          <p className="mt-2.5 max-w-prose break-words text-sm leading-relaxed text-slate-600">
            {website?.aboutText ||
              `${library.name} provides a peaceful, distraction-free study environment with dedicated seats and flexible shifts.`}
          </p>

          {(website?.openingHours || library.city) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {website?.openingHours && (
                <div
                  className="inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold"
                  style={{
                    backgroundColor: theme.primarySoft,
                    borderColor: theme.primaryBorder,
                    color: theme.primary,
                  }}
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>Opening Hours: {website.openingHours}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {showFacilities && (
          <div
            id="facilities"
            className="min-w-0 scroll-mt-20 rounded-2xl border border-slate-200/80 p-5 shadow-sm sm:p-6 lg:col-span-7"
            style={{ backgroundColor: theme.sectionSurfaceAlt }}
          >
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
                  {facilitiesTitle}
                </h2>
                <p className="text-xs text-slate-500">
                  Designed for focused, comfortable study sessions
                </p>
              </div>
              {facilities.length > 0 && (
                <Badge variant="outline" className="bg-white">
                  {facilities.length} Amenities
                </Badge>
              )}
            </div>

            {facilities.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-4 text-sm leading-relaxed text-slate-600">
                High-speed WiFi, Quiet Reading Hall, Dedicated Cabins, CCTV Security, Filtered
                Drinking Water.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {facilities.map((facility) => {
                  const { Icon, tintBg, tintColor } = resolveFacilityVisual(facility);
                  return (
                    <div
                      key={facility}
                      className="site-card-lift flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 shadow-xs"
                    >
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                        style={{ backgroundColor: tintBg, color: tintColor }}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 break-words text-xs font-semibold text-slate-800 sm:text-[13px]">
                        {facility}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
