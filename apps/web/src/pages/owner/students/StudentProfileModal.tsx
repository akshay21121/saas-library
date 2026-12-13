import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  ExternalLink,
  FileText,
  GraduationCap,
  History,
  IndianRupee,
  MessageCircle,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ApiClientError } from '@/lib/api';
import {
  fetchWhatsappOverviewApi,
  markManualWhatsappOpenedApi,
  sendWhatsappReceiptApi,
  sendWhatsappWelcomeApi,
} from '@/lib/billingApi';
import {
  fetchStudentProfileApi,
  updateAdmissionApi,
  uploadStudentPhotoApi,
} from '@/lib/studentsAttendanceApi';
import {
  buildManualWhatsappReceiptUrl,
  buildManualWhatsappWelcomeUrl,
} from '@/lib/whatsappReminder';
import { useAuthStore } from '@/store/authStore';

interface Props {
  studentId: string;
  isReadOnly: boolean;
  onClose: () => void;
  onOpenAdmission: () => void;
  onOpenRenew?: () => void;
}

export function StudentProfileModal({
  studentId,
  isReadOnly,
  onClose,
  onOpenAdmission,
  onOpenRenew,
}: Props) {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [waStatusMsg, setWaStatusMsg] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ['student-profile', studentId],
    queryFn: () => fetchStudentProfileApi(studentId),
  });

  const whatsappQuery = useQuery({
    queryKey: ['owner-whatsapp'],
    queryFn: fetchWhatsappOverviewApi,
  });

  const waConfig = whatsappQuery.data?.config;
  const waMode = waConfig?.whatsappReminderMode ?? 'MANUAL';
  const waLibraryName = whatsappQuery.data?.libraryName || user?.tenantName || 'Study Library';
  const waCurrency = whatsappQuery.data?.currency || 'INR';
  const waContact = waConfig?.whatsappManualNumber || waConfig?.contactNumber || '';
  const waWelcomeEnabled = waConfig?.whatsappWelcomeEnabled ?? true;
  const waWelcomeMessage = waConfig?.whatsappWelcomeMessage ?? '';
  const waWelcomeAutoReady = Boolean(
    waMode === 'AUTOMATIC' &&
      waConfig?.whatsappEnabled &&
      waConfig?.whatsappPhoneId &&
      waConfig?.whatsappWelcomeAutoEnabled &&
      waConfig?.whatsappWelcomeTemplateApproved &&
      waWelcomeEnabled,
  );
  const waReceiptEnabled = waConfig?.whatsappReceiptEnabled ?? true;
  const waReceiptMessage = waConfig?.whatsappReceiptMessage ?? '';
  const waReceiptAutoReady = Boolean(
    waMode === 'AUTOMATIC' &&
      waConfig?.whatsappEnabled &&
      waConfig?.whatsappPhoneId &&
      waConfig?.whatsappReceiptAutoEnabled &&
      waConfig?.whatsappReceiptTemplateApproved &&
      waReceiptEnabled,
  );

  const sendWelcomeMutation = useMutation({
    mutationFn: (admissionId: string) =>
      sendWhatsappWelcomeApi({ studentId, admissionId }),
    onSuccess: (res) => {
      setUploadError(null);
      setWaStatusMsg(
        res.log.status === 'FAILED'
          ? `Welcome WhatsApp failed: ${res.log.errorMessage ?? 'Delivery failed'}`
          : res.deduplicated
            ? 'Welcome WhatsApp already dispatched for this admission.'
            : 'Welcome WhatsApp sent via Cloud API.',
      );
      void queryClient.invalidateQueries({ queryKey: ['owner-whatsapp'] });
    },
    onError: (err) => {
      setUploadError(err instanceof ApiClientError ? err.message : 'Failed to send Welcome WhatsApp');
    },
  });

  const sendReceiptMutation = useMutation({
    mutationFn: (paymentId: string) => sendWhatsappReceiptApi({ paymentId }),
    onSuccess: (res) => {
      setUploadError(null);
      setWaStatusMsg(
        res.log.status === 'FAILED'
          ? `Payment receipt failed: ${res.log.errorMessage ?? 'Delivery failed'}`
          : res.deduplicated
            ? 'Payment receipt already sent via WhatsApp.'
            : 'Payment receipt sent via Cloud API.',
      );
      void queryClient.invalidateQueries({ queryKey: ['owner-whatsapp'] });
    },
    onError: (err) => {
      setUploadError(err instanceof ApiClientError ? err.message : 'Failed to send receipt WhatsApp');
    },
  });

  const photoMutation = useMutation({
    mutationFn: (file: File) => uploadStudentPhotoApi(studentId, file),
    onSuccess: () => {
      setUploadError(null);
      void queryClient.invalidateQueries({ queryKey: ['student-profile', studentId] });
      void queryClient.invalidateQueries({ queryKey: ['owner-students'] });
    },
    onError: (err) => {
      setUploadError(
        err instanceof ApiClientError ? err.message : 'Failed to upload photo',
      );
    },
  });

  const admissionMutation = useMutation({
    mutationFn: ({
      admissionId,
      status,
    }: {
      admissionId: string;
      status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'SUSPENDED';
    }) => updateAdmissionApi(admissionId, { status }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['student-profile', studentId] });
      void queryClient.invalidateQueries({ queryKey: ['owner-students'] });
    },
  });

  const profile = profileQuery.data;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold">Student Profile</h2>
          </div>
          <button
            type="button"
            aria-label="Close profile"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {profileQuery.isLoading || !profile ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            Loading student profile...
          </div>
        ) : (
          <div className="space-y-6">
            {waStatusMsg && (
              <div className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {waStatusMsg}
              </div>
            )}
            <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border p-4">
              <div className="flex items-start gap-4">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
                  {profile.student.photoUrl ? (
                    <img
                      src={profile.student.photoUrl}
                      alt={profile.student.fullName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Camera className="h-6 w-6 text-muted-foreground" />
                  )}
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-semibold">{profile.student.fullName}</h3>
                    <Badge variant={profile.student.isActive ? 'default' : 'secondary'}>
                      {profile.student.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Mobile: {profile.student.mobile}
                    {profile.student.email ? ` • ${profile.student.email}` : ''}
                  </p>
                  {profile.student.examPreparing && (
                    <p className="text-xs text-muted-foreground">
                      Preparing for:{' '}
                      <strong className="text-foreground">
                        {profile.student.examPreparing}
                      </strong>
                    </p>
                  )}
                  <div className="pt-1">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-primary hover:underline">
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {photoMutation.isPending ? 'Uploading...' : 'Upload Photo'}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        disabled={isReadOnly || photoMutation.isPending}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) photoMutation.mutate(file);
                        }}
                      />
                    </label>
                    {uploadError && (
                      <p className="mt-1 text-xs text-destructive">{uploadError}</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {onOpenRenew && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onOpenRenew}
                    disabled={isReadOnly || !profile.student.isActive}
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    Renew Membership
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={onOpenAdmission}
                  disabled={isReadOnly || !profile.student.isActive}
                >
                  New Admission
                </Button>
              </div>
            </div>

            <div className="grid gap-4 text-sm sm:grid-cols-2">
              <div className="rounded-md border p-3">
                <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                  Guardian & Address
                </p>
                <p>
                  Guardian: {profile.student.guardianName || '—'}{' '}
                  {profile.student.guardianMobile
                    ? `(${profile.student.guardianMobile})`
                    : ''}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {profile.student.address || 'No address saved'}
                </p>
              </div>
              <div className="rounded-md border p-3">
                <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                  ID Proof & Attendance Stats
                </p>
                <p>
                  ID:{' '}
                  {profile.student.idProofType
                    ? `${profile.student.idProofType} — ${profile.student.idProofNumber || 'N/A'}`
                    : 'Not provided'}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Recent 30 logs: {profile.attendanceSummary.present} Present •{' '}
                  {profile.attendanceSummary.late} Late •{' '}
                  {profile.attendanceSummary.absent} Absent
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold">
                <FileText className="h-4 w-4" />
                Admissions ({profile.admissions.length})
              </h4>
              {profile.admissions.length === 0 ? (
                <p className="text-xs text-muted-foreground">No admissions recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {profile.admissions.map((adm) => {
                    const matchedBooking =
                      profile.bookings.find((b) => b.admissionId === adm.id) ??
                      profile.bookings.find((b) => b.status === 'BOOKED' || b.status === 'RESERVED') ??
                      null;
                    const admSeatLabel = matchedBooking?.seat?.seatNumber
                      ? `Seat #${matchedBooking.seat.seatNumber}`
                      : 'To be assigned';
                    const admShiftLabel = matchedBooking?.shift?.name || 'Standard Shift';

                    return (
                      <div
                        key={adm.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-xs"
                      >
                        <div>
                          <span className="font-mono font-semibold">{adm.admissionNo}</span>{' '}
                          <Badge variant="outline">{adm.status}</Badge>
                          <p className="mt-1 text-muted-foreground">
                            Plan: {adm.feeStructure?.name || 'Custom'} • Start:{' '}
                            {adm.startDate.slice(0, 10)}
                            {adm.endDate ? ` • End: ${adm.endDate.slice(0, 10)}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {waWelcomeEnabled && !isReadOnly && (
                            waMode === 'MANUAL' ? (
                              <a
                                href={buildManualWhatsappWelcomeUrl({
                                  studentName: profile.student.fullName,
                                  studentMobile: profile.student.mobile,
                                  libraryName: waLibraryName,
                                  seatNumber: admSeatLabel,
                                  shiftName: admShiftLabel,
                                  startDate: adm.startDate,
                                  endDate: adm.endDate,
                                  libraryContact: waContact,
                                  customTemplate: waWelcomeMessage,
                                  currency: waCurrency,
                                })}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => {
                                  void markManualWhatsappOpenedApi({
                                    studentId: profile.student.id,
                                    admissionId: adm.id,
                                    messageCategory: 'ADMISSION_WELCOME',
                                  }).catch(() => undefined);
                                }}
                              >
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="gap-1 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                  Send Welcome WhatsApp
                                  <ExternalLink className="h-3 w-3 opacity-75" />
                                </Button>
                              </a>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={
                                  !waWelcomeAutoReady ||
                                  profile.student.whatsappOptIn === false ||
                                  sendWelcomeMutation.isPending
                                }
                                title={
                                  waWelcomeAutoReady
                                    ? 'Send approved Admission Welcome via WhatsApp Cloud API'
                                    : 'Automatic Welcome message requires Super Admin approval'
                                }
                                onClick={() => sendWelcomeMutation.mutate(adm.id)}
                              >
                                <MessageCircle className="mr-1 h-3.5 w-3.5" />
                                Send Welcome WhatsApp
                              </Button>
                            )
                          )}
                          {adm.status === 'ACTIVE' && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isReadOnly || admissionMutation.isPending}
                                onClick={() =>
                                  admissionMutation.mutate({
                                    admissionId: adm.id,
                                    status: 'COMPLETED',
                                  })
                                }
                              >
                                Complete
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isReadOnly || admissionMutation.isPending}
                                onClick={() =>
                                  admissionMutation.mutate({
                                    admissionId: adm.id,
                                    status: 'CANCELLED',
                                  })
                                }
                              >
                                Cancel
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <h4 className="text-sm font-semibold">
                  Seat Bookings ({profile.bookings.length})
                </h4>
                {profile.bookings.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No bookings yet.</p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {profile.bookings.slice(0, 6).map((b) => (
                      <div key={b.id} className="rounded border p-2">
                        <span className="font-medium">
                          Seat #{b.seat?.seatNumber ?? '?'}
                        </span>{' '}
                        • {b.shift?.name ?? 'Shift'} ({b.shift?.shortLabel}) —{' '}
                        <span className="font-semibold">{b.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold">
                  <IndianRupee className="h-4 w-4" />
                  Invoices & Payments
                </h4>
                {profile.invoices.length === 0 && profile.payments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No invoices or payments recorded yet.
                  </p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {profile.invoices.slice(0, 8).map((inv) => (
                      <div key={inv.id} className="rounded border p-2 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold">{inv.invoiceNumber}</span>
                          <Badge variant={inv.status === 'PAID' ? 'success' : 'outline'}>
                            {inv.status}
                          </Badge>
                        </div>
                        <p className="text-slate-700">
                          Paid ₹{inv.paidAmount} / ₹{inv.totalAmount} • Due:{' '}
                          {inv.dueDate.slice(0, 10)}
                        </p>
                        {(inv.membershipPlan || inv.billingPeriodStart) && (
                          <p className="text-[11px] text-muted-foreground">
                            {inv.membershipPlan ? `${inv.membershipPlan} • ` : ''}
                            {inv.billingPeriodStart
                              ? `Period: ${inv.billingPeriodStart} to ${inv.billingPeriodEnd ?? '—'}`
                              : ''}
                          </p>
                        )}
                      </div>
                    ))}
                    {profile.payments.slice(0, 8).map((p) => (
                      <div
                        key={p.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border bg-slate-50/70 p-2"
                      >
                        <div>
                          <span className="font-mono font-semibold">
                            {p.receipt?.receiptNumber ?? 'Payment'}
                          </span>{' '}
                          • {waCurrency} {p.amount} ({p.method})
                          <p className="text-[11px] text-muted-foreground">
                            Date: {p.paidAt.slice(0, 10)} • Remaining: {waCurrency}{' '}
                            {(p.remainingBalance ?? 0).toLocaleString('en-IN')}
                          </p>
                        </div>
                        {p.receipt && waReceiptEnabled && !isReadOnly && (
                          waMode === 'MANUAL' ? (
                            <a
                              href={buildManualWhatsappReceiptUrl({
                                studentName: profile.student.fullName,
                                studentMobile: profile.student.mobile,
                                libraryName: waLibraryName,
                                receiptNumber: p.receipt.receiptNumber,
                                amountPaid: p.amount,
                                paymentDate: p.paidAt,
                                paymentMode: p.method,
                                remainingBalance: p.remainingBalance ?? 0,
                                libraryContact: waContact,
                                customTemplate: waReceiptMessage,
                                currency: waCurrency,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                void markManualWhatsappOpenedApi({
                                  studentId: profile.student.id,
                                  invoiceId: p.invoiceId ?? undefined,
                                  paymentId: p.id,
                                  messageCategory: 'PAYMENT_RECEIPT',
                                }).catch(() => undefined);
                              }}
                              className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline"
                            >
                              <MessageCircle className="h-3 w-3" />
                              Send Receipt on WhatsApp
                            </a>
                          ) : (
                            <button
                              type="button"
                              disabled={
                                !waReceiptAutoReady ||
                                profile.student.whatsappOptIn === false ||
                                sendReceiptMutation.isPending
                              }
                              title={
                                waReceiptAutoReady
                                  ? 'Send approved Payment Receipt via WhatsApp Cloud API'
                                  : 'Automatic Payment Receipt requires Super Admin approval'
                              }
                              className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline disabled:opacity-50"
                              onClick={() => sendReceiptMutation.mutate(p.id)}
                            >
                              <MessageCircle className="h-3 w-3" />
                              Send Receipt on WhatsApp
                            </button>
                          )
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold">
                <History className="h-4 w-4" />
                Renewal History ({profile.renewals?.length ?? 0})
              </h4>
              {!profile.renewals || profile.renewals.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No membership renewals recorded yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {profile.renewals.map((ren) => (
                    <div
                      key={ren.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-slate-50/70 p-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">
                            {ren.newStartDate.slice(0, 10)} → {ren.newEndDate.slice(0, 10)}
                          </span>
                          <Badge variant="outline">
                            {ren.durationOption.replace('_', ' ')} ({ren.durationDays}d)
                          </Badge>
                          {ren.invoiceNumber && (
                            <Badge variant="secondary">{ren.invoiceNumber}</Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {ren.previousEndDate
                            ? `Previous: ${ren.previousStartDate?.slice(0, 10) ?? '—'} → ${ren.previousEndDate.slice(0, 10)} • `
                            : ''}
                          {ren.seatNumber ? `Seat #${ren.seatNumber}` : 'No seat'}
                          {ren.shiftName ? ` (${ren.shiftName})` : ''} • Fee: ₹
                          {ren.totalAmount.toLocaleString('en-IN')}
                        </p>
                      </div>
                      <div className="text-right text-[11px] text-muted-foreground">
                        <p>Renewed {new Date(ren.createdAt).toLocaleDateString()}</p>
                        {ren.performedByName && <p>By {ren.performedByName}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
