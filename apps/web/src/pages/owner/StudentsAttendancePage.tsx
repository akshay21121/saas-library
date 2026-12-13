import {
  ID_PROOF_TYPES,
  createStudentSchema,
  type AttendanceStatusValue,
} from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarCheck2,
  CheckCircle2,
  Edit3,
  Eye,
  GraduationCap,
  LogIn,
  LogOut,
  Plus,
  Power,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  checkInOutAttendanceApi,
  createStudentApi,
  fetchDailyAttendanceApi,
  fetchMonthlyAttendanceSummaryApi,
  fetchStudentsApi,
  markAttendanceApi,
  updateStudentApi,
  type StudentListItemDto,
} from '@/lib/studentsAttendanceApi';
import { useAuthStore } from '@/store/authStore';
import { AdmissionModal } from './students/AdmissionModal';
import { RenewMembershipModal } from './students/RenewMembershipModal';
import { StudentProfileModal } from './students/StudentProfileModal';
import { UpcomingRenewalsSection } from './students/UpcomingRenewalsSection';

interface StudentFormState {
  id: string | null;
  fullName: string;
  mobile: string;
  email: string;
  guardianName: string;
  guardianMobile: string;
  address: string;
  idProofType: string;
  idProofNumber: string;
  examPreparing: string;
  whatsappOptIn: boolean;
  isActive: boolean;
}

const DEFAULT_STUDENT_FORM: StudentFormState = {
  id: null,
  fullName: '',
  mobile: '',
  email: '',
  guardianName: '',
  guardianMobile: '',
  address: '',
  idProofType: '',
  idProofNumber: '',
  examPreparing: '',
  whatsappOptIn: true,
  isActive: true,
};

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiClientError) return err.message;
  if (err instanceof Error) return err.message;
  return fallback;
}

function formatTimeShort(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function StudentsAttendancePage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;
  const [searchParams] = useSearchParams();

  const initialTab =
    searchParams.get('tab') === 'renewals'
      ? 'renewals'
      : searchParams.get('tab') === 'attendance'
        ? 'attendance'
        : searchParams.get('tab') === 'summary'
          ? 'summary'
          : 'students';

  const [activeTab, setActiveTab] = useState<'students' | 'renewals' | 'attendance' | 'summary'>(
    initialTab,
  );
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  // Students filters & modals
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [shiftFilter, setShiftFilter] = useState('');
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [studentForm, setStudentForm] = useState<StudentFormState>(DEFAULT_STUDENT_FORM);
  const [studentFormError, setStudentFormError] = useState<string | null>(null);
  const [profileStudentId, setProfileStudentId] = useState<string | null>(null);
  const [admissionStudent, setAdmissionStudent] = useState<StudentListItemDto | null>(
    null,
  );
  const [renewTarget, setRenewTarget] = useState<{
    studentId: string;
    admissionId?: string | null;
  } | null>(null);

  // Attendance controls
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attShiftId, setAttShiftId] = useState('');
  const [attSearch, setAttSearch] = useState('');
  const [summaryMonth, setSummaryMonth] = useState(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [summaryShiftId, setSummaryShiftId] = useState('');

  const studentsQuery = useQuery({
    queryKey: ['owner-students', search, statusFilter, shiftFilter],
    queryFn: () =>
      fetchStudentsApi({
        search: search || undefined,
        status: statusFilter,
        shiftId: shiftFilter || undefined,
      }),
  });

  const attendanceQuery = useQuery({
    queryKey: ['owner-attendance', attDate, attShiftId, attSearch],
    queryFn: () =>
      fetchDailyAttendanceApi({
        date: attDate,
        shiftId: attShiftId || undefined,
        search: attSearch || undefined,
      }),
    enabled: activeTab === 'attendance',
  });

  const summaryQuery = useQuery({
    queryKey: ['owner-attendance-summary', summaryMonth, summaryShiftId],
    queryFn: () =>
      fetchMonthlyAttendanceSummaryApi({
        month: summaryMonth,
        shiftId: summaryShiftId || undefined,
      }),
    enabled: activeTab === 'summary',
  });

  const students = studentsQuery.data?.students ?? [];
  const shifts = studentsQuery.data?.shifts ?? [];
  const feeStructures = studentsQuery.data?.feeStructures ?? [];
  const seats = studentsQuery.data?.seats ?? [];

  function invalidateStudentDependents() {
    void queryClient.invalidateQueries({ queryKey: ['owner-students'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-attendance'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-attendance-summary'] });
  }

  const saveStudentMutation = useMutation({
    mutationFn: async (form: StudentFormState) => {
      const parsed = createStudentSchema.safeParse({
        fullName: form.fullName,
        mobile: form.mobile,
        email: form.email || undefined,
        guardianName: form.guardianName || undefined,
        guardianMobile: form.guardianMobile || undefined,
        address: form.address || undefined,
        idProofType: form.idProofType || undefined,
        idProofNumber: form.idProofNumber || undefined,
        examPreparing: form.examPreparing || undefined,
        whatsappOptIn: form.whatsappOptIn,
        isActive: form.isActive,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid student details');
      }
      if (form.id) {
        return updateStudentApi(form.id, parsed.data);
      }
      return createStudentApi(parsed.data);
    },
    onSuccess: (res) => {
      setStudentModalOpen(false);
      setStudentFormError(null);
      setFeedbackError(null);
      setFeedbackSuccess(`Saved student "${res.student.fullName}".`);
      invalidateStudentDependents();
    },
    onError: (err) => {
      setStudentFormError(getErrorMessage(err, 'Failed to save student'));
    },
  });

  const toggleStudentStatusMutation = useMutation({
    mutationFn: ({ studentId, isActive }: { studentId: string; isActive: boolean }) =>
      updateStudentApi(studentId, { isActive }),
    onSuccess: (res) => {
      setFeedbackError(null);
      setFeedbackSuccess(
        `${res.student.fullName} is now ${res.student.isActive ? 'active' : 'inactive'}.`,
      );
      invalidateStudentDependents();
    },
    onError: (err) => {
      setFeedbackSuccess(null);
      setFeedbackError(getErrorMessage(err, 'Failed to update student status'));
    },
  });

  const markAttendanceMutation = useMutation({
    mutationFn: (records: Array<{ studentId: string; status: AttendanceStatusValue }>) =>
      markAttendanceApi({
        date: attDate,
        shiftId: attShiftId || null,
        records,
      }),
    onSuccess: () => {
      setFeedbackError(null);
      void queryClient.invalidateQueries({ queryKey: ['owner-attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-attendance-summary'] });
    },
    onError: (err) => {
      setFeedbackError(getErrorMessage(err, 'Failed to mark attendance'));
    },
  });

  const checkInOutMutation = useMutation({
    mutationFn: (params: { studentId: string; action: 'CHECK_IN' | 'CHECK_OUT' }) =>
      checkInOutAttendanceApi({
        studentId: params.studentId,
        date: attDate,
        shiftId: attShiftId || null,
        action: params.action,
      }),
    onSuccess: () => {
      setFeedbackError(null);
      void queryClient.invalidateQueries({ queryKey: ['owner-attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-attendance-summary'] });
    },
    onError: (err) => {
      setFeedbackError(getErrorMessage(err, 'Check-in/out failed'));
    },
  });

  function openCreateStudentModal() {
    setStudentFormError(null);
    setStudentForm(DEFAULT_STUDENT_FORM);
    setStudentModalOpen(true);
  }

  function openEditStudentModal(student: StudentListItemDto) {
    setStudentFormError(null);
    setStudentForm({
      id: student.id,
      fullName: student.fullName,
      mobile: student.mobile,
      email: student.email ?? '',
      guardianName: student.guardianName ?? '',
      guardianMobile: student.guardianMobile ?? '',
      address: student.address ?? '',
      idProofType: student.idProofType ?? '',
      idProofNumber: student.idProofNumber ?? '',
      examPreparing: student.examPreparing ?? '',
      whatsappOptIn: student.whatsappOptIn !== false,
      isActive: student.isActive,
    });
    setStudentModalOpen(true);
  }

  const attendanceRows = attendanceQuery.data?.rows ?? [];
  const attendanceStats = attendanceQuery.data?.stats;

  function handleMarkAllUnmarkedPresent() {
    const unmarked = attendanceRows
      .filter((r) => !r.attendance)
      .map((r) => ({ studentId: r.studentId, status: 'PRESENT' as const }));
    if (unmarked.length === 0) return;
    markAttendanceMutation.mutate(unmarked);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Students & Attendance</h1>
          <p className="text-sm text-muted-foreground">
            Manage student profiles, admissions, ID proofs, and daily/shift-wise attendance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={activeTab === 'students' ? 'default' : 'outline'}
            onClick={() => setActiveTab('students')}
          >
            <Users className="mr-2 h-4 w-4" />
            Students ({students.length})
          </Button>
          <Button
            type="button"
            variant={activeTab === 'renewals' ? 'default' : 'outline'}
            onClick={() => setActiveTab('renewals')}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Upcoming Renewals
          </Button>
          <Button
            type="button"
            variant={activeTab === 'attendance' ? 'default' : 'outline'}
            onClick={() => setActiveTab('attendance')}
          >
            <CalendarCheck2 className="mr-2 h-4 w-4" />
            Daily Attendance
          </Button>
          <Button
            type="button"
            variant={activeTab === 'summary' ? 'default' : 'outline'}
            onClick={() => setActiveTab('summary')}
          >
            <GraduationCap className="mr-2 h-4 w-4" />
            Monthly Summary
          </Button>
        </div>
      </div>

      {feedbackError && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {feedbackError}
        </div>
      )}

      {feedbackSuccess && (
        <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">
          {feedbackSuccess}
        </div>
      )}

      {activeTab === 'students' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search name, mobile, exam, ADM..."
                  className="pl-8"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select
                aria-label="Filter by student status"
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')
                }
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active Only</option>
                <option value="INACTIVE">Inactive Only</option>
              </select>
              <select
                aria-label="Filter by shift"
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={shiftFilter}
                onChange={(e) => setShiftFilter(e.target.value)}
              >
                <option value="">All Shifts</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.shortLabel} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            <Button
              type="button"
              onClick={openCreateStudentModal}
              disabled={isReadOnly}
            >
              <Plus className="mr-2 h-4 w-4" />
              Add Student
            </Button>
          </div>

          {studentsQuery.isLoading ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Loading student directory...
              </CardContent>
            </Card>
          ) : students.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No students match the current filter. Add your first student to get started.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {students.map((student) => (
                <Card key={student.id}>
                  <CardContent className="space-y-3 pt-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-primary/10 text-sm font-semibold text-primary">
                          {student.photoUrl ? (
                            <img
                              src={student.photoUrl}
                              alt={student.fullName}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            student.fullName.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-semibold">{student.fullName}</h3>
                            <Badge variant={student.isActive ? 'default' : 'secondary'}>
                              {student.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {student.mobile}
                            {student.examPreparing ? ` • ${student.examPreparing}` : ''}
                          </p>
                          {student.activeAdmission ? (
                            <p className="text-xs text-emerald-700">
                              {student.activeAdmission.admissionNo}
                              {student.activeAdmission.feeStructureName
                                ? ` • ${student.activeAdmission.feeStructureName}`
                                : ''}
                            </p>
                          ) : student.scheduledAdmission ? (
                            <p className="text-xs text-blue-700">
                              Scheduled ({student.scheduledAdmission.startDate.slice(0, 10)}):{' '}
                              {student.scheduledAdmission.admissionNo}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`View profile for ${student.fullName}`}
                          onClick={() => setProfileStudentId(student.id)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Admit ${student.fullName}`}
                          onClick={() => setAdmissionStudent(student)}
                          disabled={isReadOnly || !student.isActive}
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Renew membership for ${student.fullName}`}
                          title="Renew Membership"
                          onClick={() =>
                            setRenewTarget({
                              studentId: student.id,
                              admissionId: student.activeAdmission?.id ?? null,
                            })
                          }
                          disabled={isReadOnly || !student.isActive}
                        >
                          <RefreshCw className="h-3.5 w-3.5 text-primary" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Edit ${student.fullName}`}
                          onClick={() => openEditStudentModal(student)}
                          disabled={isReadOnly}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={
                            student.isActive
                              ? `Deactivate ${student.fullName}`
                              : `Activate ${student.fullName}`
                          }
                          onClick={() =>
                            toggleStudentStatusMutation.mutate({
                              studentId: student.id,
                              isActive: !student.isActive,
                            })
                          }
                          disabled={
                            isReadOnly ||
                            toggleStudentStatusMutation.isPending ||
                            (student.isActive && student.activeBookings.length > 0)
                          }
                        >
                          <Power className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 border-t pt-2">
                      {student.activeBookings.length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          No active seat assigned
                        </span>
                      ) : (
                        student.activeBookings.map((b) => (
                          <Badge key={b.id} variant="outline" className="text-xs">
                            Seat #{b.seatNumber} • {b.shiftShortLabel} ({b.status})
                          </Badge>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'renewals' && (
        <UpcomingRenewalsSection
          isReadOnly={isReadOnly}
          onViewProfile={(sid) => setProfileStudentId(sid)}
          onRenewClick={(item) =>
            setRenewTarget({
              studentId: item.studentId,
              admissionId: item.admissionId,
            })
          }
        />
      )}

      {activeTab === 'attendance' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="date"
                aria-label="Attendance date"
                className="w-40"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
              />
              <select
                aria-label="Attendance shift"
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={attShiftId}
                onChange={(e) => setAttShiftId(e.target.value)}
              >
                <option value="">General (All Shifts)</option>
                {(attendanceQuery.data?.shifts ?? shifts).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.shortLabel} — {s.name}
                  </option>
                ))}
              </select>
              <Input
                placeholder="Search student..."
                className="w-52"
                value={attSearch}
                onChange={(e) => setAttSearch(e.target.value)}
              />
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handleMarkAllUnmarkedPresent}
              disabled={
                isReadOnly ||
                markAttendanceMutation.isPending ||
                (attendanceStats?.unmarked ?? 0) === 0
              }
            >
              <CheckCircle2 className="mr-2 h-4 w-4" />
              Mark Unmarked Present ({attendanceStats?.unmarked ?? 0})
            </Button>
          </div>

          {attendanceStats && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Present</p>
                  <p className="text-xl font-bold text-emerald-600">
                    {attendanceStats.present}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Late</p>
                  <p className="text-xl font-bold text-amber-600">
                    {attendanceStats.late}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Absent</p>
                  <p className="text-xl font-bold text-rose-600">
                    {attendanceStats.absent}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs text-muted-foreground">Unmarked</p>
                  <p className="text-xl font-bold">{attendanceStats.unmarked}</p>
                </CardContent>
              </Card>
            </div>
          )}

          {attendanceQuery.isLoading ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Loading daily attendance register...
              </CardContent>
            </Card>
          ) : attendanceRows.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No active students found for attendance marking.
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="divide-y p-0">
                {attendanceRows.map((row) => (
                  <div
                    key={row.studentId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{row.fullName}</span>
                        {row.activeBookings.map((b, idx) => (
                          <Badge key={idx} variant="outline" className="text-xs">
                            Seat #{b.seatNumber} ({b.shiftShortLabel})
                          </Badge>
                        ))}
                        {row.attendance && (
                          <Badge
                            variant={
                              row.attendance.status === 'PRESENT'
                                ? 'success'
                                : row.attendance.status === 'LATE'
                                  ? 'warning'
                                  : 'outline'
                            }
                            className={
                              row.attendance.status === 'ABSENT'
                                ? 'border-rose-300 bg-rose-50 text-rose-700'
                                : undefined
                            }
                          >
                            {row.attendance.status}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {row.mobile}
                        {row.attendance?.checkInAt
                          ? ` • In: ${formatTimeShort(row.attendance.checkInAt)}`
                          : ''}
                        {row.attendance?.checkOutAt
                          ? ` • Out: ${formatTimeShort(row.attendance.checkOutAt)}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['PRESENT', 'LATE', 'ABSENT'] as const).map((status) => (
                        <Button
                          key={status}
                          type="button"
                          size="sm"
                          variant={
                            row.attendance?.status === status ? 'default' : 'outline'
                          }
                          disabled={isReadOnly || markAttendanceMutation.isPending}
                          onClick={() =>
                            markAttendanceMutation.mutate([
                              { studentId: row.studentId, status },
                            ])
                          }
                        >
                          {status}
                        </Button>
                      ))}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isReadOnly || checkInOutMutation.isPending}
                        onClick={() =>
                          checkInOutMutation.mutate({
                            studentId: row.studentId,
                            action: 'CHECK_IN',
                          })
                        }
                        title="Record Check-In timestamp"
                      >
                        <LogIn className="mr-1 h-3.5 w-3.5" />
                        In
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={
                          isReadOnly ||
                          checkInOutMutation.isPending ||
                          !row.attendance?.checkInAt
                        }
                        onClick={() =>
                          checkInOutMutation.mutate({
                            studentId: row.studentId,
                            action: 'CHECK_OUT',
                          })
                        }
                        title="Record Check-Out timestamp"
                      >
                        <LogOut className="mr-1 h-3.5 w-3.5" />
                        Out
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {activeTab === 'summary' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Input
              type="month"
              aria-label="Summary month"
              className="w-44"
              value={summaryMonth}
              onChange={(e) => setSummaryMonth(e.target.value)}
            />
            <select
              aria-label="Summary shift"
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={summaryShiftId}
              onChange={(e) => setSummaryShiftId(e.target.value)}
            >
              <option value="">All Shifts Combined</option>
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortLabel} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Monthly Attendance Summary ({summaryMonth})
              </CardTitle>
              <CardDescription>
                Per-student attendance breakdown across marked sessions.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {summaryQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Calculating summary...</p>
              ) : (summaryQuery.data?.students ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No active students found.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs text-muted-foreground">
                        <th className="py-2 pr-4">Student</th>
                        <th className="py-2 pr-4">Mobile</th>
                        <th className="py-2 pr-4">Present</th>
                        <th className="py-2 pr-4">Late</th>
                        <th className="py-2 pr-4">Absent</th>
                        <th className="py-2 pr-4">Marked</th>
                        <th className="py-2">Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(summaryQuery.data?.students ?? []).map((st) => (
                        <tr key={st.studentId}>
                          <td className="py-2 pr-4 font-medium">{st.fullName}</td>
                          <td className="py-2 pr-4 text-muted-foreground">{st.mobile}</td>
                          <td className="py-2 pr-4 text-emerald-600">{st.present}</td>
                          <td className="py-2 pr-4 text-amber-600">{st.late}</td>
                          <td className="py-2 pr-4 text-rose-600">{st.absent}</td>
                          <td className="py-2 pr-4">{st.totalMarked}</td>
                          <td className="py-2 font-semibold">{st.attendancePercent}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {studentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border bg-card p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                {studentForm.id ? 'Edit Student' : 'Add New Student'}
              </h2>
              <button
                type="button"
                aria-label="Close student modal"
                onClick={() => setStudentModalOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {studentFormError && (
              <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {studentFormError}
              </div>
            )}

            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                setStudentFormError(null);
                saveStudentMutation.mutate(studentForm);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="st-name">Full Name</Label>
                  <Input
                    id="st-name"
                    value={studentForm.fullName}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, fullName: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="st-mobile">Mobile Number</Label>
                  <Input
                    id="st-mobile"
                    value={studentForm.mobile}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, mobile: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="st-email">Email (Optional)</Label>
                  <Input
                    id="st-email"
                    type="email"
                    value={studentForm.email}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, email: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="st-exam">Exam Preparing For</Label>
                  <Input
                    id="st-exam"
                    placeholder="e.g. UPSC, NEET, JEE, SSC"
                    value={studentForm.examPreparing}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, examPreparing: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="st-gname">Guardian Name</Label>
                  <Input
                    id="st-gname"
                    value={studentForm.guardianName}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, guardianName: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="st-gmobile">Guardian Mobile</Label>
                  <Input
                    id="st-gmobile"
                    value={studentForm.guardianMobile}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, guardianMobile: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="st-idtype">ID Proof Type</Label>
                  <select
                    id="st-idtype"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={studentForm.idProofType}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, idProofType: e.target.value }))
                    }
                  >
                    <option value="">Select ID proof</option>
                    {ID_PROOF_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="st-idnum">ID Proof Number</Label>
                  <Input
                    id="st-idnum"
                    value={studentForm.idProofNumber}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, idProofNumber: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="st-address">Address</Label>
                <Input
                  id="st-address"
                  value={studentForm.address}
                  onChange={(e) =>
                    setStudentForm((p) => ({ ...p, address: e.target.value }))
                  }
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={studentForm.whatsappOptIn}
                  onChange={(e) =>
                    setStudentForm((p) => ({ ...p, whatsappOptIn: e.target.checked }))
                  }
                />
                Student opted in for automated WhatsApp fee reminders
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStudentModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saveStudentMutation.isPending}>
                  {saveStudentMutation.isPending
                    ? 'Saving...'
                    : studentForm.id
                      ? 'Save Changes'
                      : 'Create Student'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {profileStudentId && (
        <StudentProfileModal
          studentId={profileStudentId}
          isReadOnly={isReadOnly}
          onClose={() => setProfileStudentId(null)}
          onOpenRenew={() => {
            const targetId = profileStudentId;
            setProfileStudentId(null);
            setRenewTarget({ studentId: targetId });
          }}
          onOpenAdmission={() => {
            const st = students.find((s) => s.id === profileStudentId);
            if (st) {
              setProfileStudentId(null);
              setAdmissionStudent(st);
            }
          }}
        />
      )}

      {renewTarget && (
        <RenewMembershipModal
          studentId={renewTarget.studentId}
          admissionId={renewTarget.admissionId}
          onClose={() => setRenewTarget(null)}
          onSuccess={(msg) => {
            setFeedbackError(null);
            setFeedbackSuccess(msg);
          }}
        />
      )}

      {admissionStudent && (
        <AdmissionModal
          student={admissionStudent}
          feeStructures={feeStructures}
          seats={seats}
          shifts={shifts}
          onClose={() => setAdmissionStudent(null)}
          onViewStudent={(id) => {
            setAdmissionStudent(null);
            setProfileStudentId(id);
          }}
          onSuccess={(msg) => {
            setFeedbackError(null);
            setFeedbackSuccess(msg);
          }}
        />
      )}
    </div>
  );
}
