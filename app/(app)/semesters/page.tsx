"use client";

import * as React from "react";
import Link from "next/link";
import {
  Archive,
  Download,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Plus,
} from "lucide-react";
import { useAppData } from "@/components/providers/AppDataProvider";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FieldLabel,
  Input,
} from "@/components/ui/primitives";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { computeAttendanceSummary } from "@/features/attendance/calculations";
import {
  downloadSemesterSummaryPdf,
  generateAttendanceCsv,
} from "@/features/reports/export";
import {
  formatReadableDate,
  getTodayDateString,
} from "@/lib/dates/timezone";
import type {
  AttendanceRecord,
  AuditLogEntry,
  DatedClassOccurrence,
  Holiday,
  Semester,
} from "@/lib/types/domain";

const DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

const DEFAULT_OFF_DAY = 0;

export default function SemestersPage() {
  const {
    profile,
    semesters,
    activeSemester,
    holidays,
    occurrences,
    attendanceRecords,
    pendingCount,
    isOnline,
    syncNow,
    selectSemesterId,
    accountFetch,
  } = useAppData();

  const [createOpen, setCreateOpen] = React.useState(false);
  const [academicDepartment,setAcademicDepartment]=React.useState("");
  const [academicCourse,setAcademicCourse]=React.useState("");
  const [academicSemester,setAcademicSemester]=React.useState(4);
  const [academicBatch,setAcademicBatch]=React.useState("A");


  const [timezone, setTimezone] = React.useState(
    profile?.timezone ?? "UTC"
  );

  const [targetPercent, setTargetPercent] = React.useState(
    profile?.defaultTargetPercent ?? 75
  );

  const [weeklyOffDays, setWeeklyOffDays] =
    React.useState<number[]>([DEFAULT_OFF_DAY]);

  const [formError, setFormError] =
    React.useState<string | null>(null);

  const [busy, setBusy] = React.useState(false);

  const [endConfirmOpen, setEndConfirmOpen] =
    React.useState(false);

  const [viewedSummary, setViewedSummary] = React.useState<{
    semester: Semester;
    holidays: Holiday[];
    occurrences: DatedClassOccurrence[];
    attendanceRecords: AttendanceRecord[];
    auditLogs: AuditLogEntry[];
  } | null>(null);

  const activeSummary = React.useMemo(() => {
    if (!activeSemester) return null;

    return computeAttendanceSummary(
      occurrences,
      attendanceRecords,
      activeSemester.targetPercent,
      new Date()
    );
  }, [activeSemester, occurrences, attendanceRecords]);

  function toggleWeeklyOff(day: number) {
    if (day < 1 || day > 6) return;

    setWeeklyOffDays((previous) => {
      if (previous.includes(day)) {
        return previous.filter((value) => value !== day);
      }

      if (previous.length >= 6) return previous;

      return [...previous, day];
    });
  }

  async function handleCreateSemester(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!isOnline) {
      setFormError("Connect to the internet to start a new semester.");
      return;
    }

    if (busy) return;

    setBusy(true);

    try {
      const res = await accountFetch("/api/semesters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          department:academicDepartment,course:academicCourse,semester:academicSemester,batch:academicBatch,
          timezone,
          weeklyOffDays: Array.from(
            new Set([DEFAULT_OFF_DAY, ...weeklyOffDays])
          ).sort((a, b) => a - b),
          targetPercent: Number(targetPercent),
        }),
      });

      const json = await res.json();

      if (!res.ok) {
        setFormError(json.error ?? "Failed to create semester");
        return;
      }

      await syncNow();
      setCreateOpen(false);
      setAcademicDepartment("");setAcademicCourse("");
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Failed to create semester"
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleEndActiveSemester() {
    if (!activeSemester || busy) return;

    setBusy(true);

    try {
      if (pendingCount > 0 && isOnline) {
        await syncNow();
      }

      const res = await accountFetch(
        `/api/semesters/${activeSemester.id}/end`,
        { method: "POST" }
      );

      const json = await res.json();

      if (!res.ok) {
        throw new Error(json.error ?? "Failed to end semester");
      }

      const endedSem = json.semester as Semester;

      setViewedSummary({
        semester: endedSem,
        holidays,
        occurrences,
        attendanceRecords,
        auditLogs: [],
      });

      await syncNow();
      setEndConfirmOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Failed to end semester"
      );
    } finally {
      setBusy(false);
    }
  }

  async function openArchivedSemester(sem: Semester) {
    if (!isOnline) {
      setFormError(
        "Connect online to inspect archived semester records."
      );
      return;
    }

    setBusy(true);

    try {
      const [bundleRes, auditRes] = await Promise.all([
        accountFetch(`/api/semesters/${sem.id}`, {
          cache: "no-store",
        }),
        accountFetch(`/api/semesters/${sem.id}/audit`, {
          cache: "no-store",
        }),
      ]);

      if (!bundleRes.ok) {
        throw new Error("Failed to load semester summary");
      }

      const bundle = await bundleRes.json();

      const audit = auditRes.ok
        ? await auditRes.json()
        : { logs: [] };

      setViewedSummary({
        semester: bundle.semester,
        holidays: bundle.holidays ?? [],
        occurrences: bundle.occurrences ?? [],
        attendanceRecords: bundle.attendanceRecords ?? [],
        auditLogs: audit.logs ?? [],
      });
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to load"
      );
    } finally {
      setBusy(false);
    }
  }

  function triggerCsvExport(
    sem: Semester,
    occs: DatedClassOccurrence[],
    att: AttendanceRecord[]
  ) {
    if (!profile) return;

    const csv = generateAttendanceCsv({
      profile,
      semester: sem,
      occurrences: occs,
      attendanceRecords: att,
    });

    const blob = new Blob([csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");

    a.href = url;
    a.download = `attendance-${sem.name.replace(
      /[^a-zA-Z0-9_-]+/g,
      "-"
    )}.csv`;

    a.click();
    URL.revokeObjectURL(url);
  }

  const summaryData = viewedSummary
    ? computeAttendanceSummary(
        viewedSummary.occurrences,
        viewedSummary.attendanceRecords,
        viewedSummary.semester.targetPercent,
        new Date()
      )
    : null;

  const archivedSemesters = semesters.filter(
    (semester) => semester.status === "archived"
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Semesters &amp; Reports
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Manage your active semester and archived academic records.
        </p>
      </div>

      {formError && (
        <Alert variant="error">{formError}</Alert>
      )}

      {activeSemester && activeSummary ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 mb-1.5">
                Active Semester
              </span>

              <CardTitle className="text-lg">
                {activeSemester.name}
              </CardTitle>

              <CardDescription>
                Started {formatReadableDate(activeSemester.startDate)}
                {" · "}
                {activeSemester.timezone}
                {" · Target "}
                {activeSemester.targetPercent}%
              </CardDescription>
            </div>

            <div className="flex flex-wrap gap-2">
              {profile && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      triggerCsvExport(
                        activeSemester,
                        occurrences,
                        attendanceRecords
                      )
                    }
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    Export CSV
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      downloadSemesterSummaryPdf({
                        profile,
                        semester: activeSemester,
                        occurrences,
                        attendanceRecords,
                      })
                    }
                  >
                    <FileText className="h-4 w-4" />
                    Download PDF
                  </Button>
                </>
              )}

              <Button
                variant="danger"
                size="sm"
                onClick={() => setEndConfirmOpen(true)}
              >
                <Archive className="h-4 w-4" />
                End Semester
              </Button>
            </div>
          </CardHeader>

          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-sm">
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
              <p className="text-xs text-slate-500">Overall</p>
              <p className="text-lg font-bold">
                {activeSummary.projection.percentage !== null
                  ? `${activeSummary.projection.percentage}%`
                  : "No data"}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
              <p className="text-xs text-slate-500">
                Present / Absent
              </p>
              <p className="text-lg font-bold">
                {activeSummary.present} / {activeSummary.absent}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
              <p className="text-xs text-slate-500">
                Unmarked (Ended)
              </p>
              <p className="text-lg font-bold text-amber-600">
                {activeSummary.unmarkedEnded}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
              <p className="text-xs text-slate-500">
                Extra / Cancelled
              </p>
              <p className="text-lg font-bold">
                {activeSummary.extraCount} / {activeSummary.cancelled}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
              <p className="text-xs text-slate-500">Holidays</p>
              <p className="text-lg font-bold">
                {holidays.length}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-7 text-center space-y-2.5">
            <FolderArchive className="mx-auto h-9 w-9 text-indigo-600" />

            <p className="font-semibold">
              No active semester
            </p>

            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Start a semester to begin attendance tracking.
            </p>

            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="h-4 w-4" />
              Start New Semester
            </Button>
          </CardContent>
        </Card>
      )}

      {viewedSummary && summaryData && (
        <Card className="border-indigo-200 dark:border-indigo-900">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>
                Semester Summary: {viewedSummary.semester.name}
              </CardTitle>
              <CardDescription>
                Started{" "}
                {formatReadableDate(viewedSummary.semester.startDate)}
                {viewedSummary.semester.endedAt
                  ? ` · Ended ${formatReadableDate(
                      viewedSummary.semester.endedAt.slice(0, 10)
                    )}`
                  : ""}
              </CardDescription>
            </div>

            <div className="flex flex-wrap gap-2">
              {profile && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      triggerCsvExport(
                        viewedSummary.semester,
                        viewedSummary.occurrences,
                        viewedSummary.attendanceRecords
                      )
                    }
                  >
                    <Download className="h-4 w-4" />
                    CSV
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      downloadSemesterSummaryPdf({
                        profile,
                        semester: viewedSummary.semester,
                        occurrences: viewedSummary.occurrences,
                        attendanceRecords: viewedSummary.attendanceRecords,
                      })
                    }
                  >
                    <FileText className="h-4 w-4" />
                    PDF Summary
                  </Button>
                </>
              )}

              <Link
                href="/history"
                onClick={() =>
                  selectSemesterId(viewedSummary.semester.id)
                }
              >
                <Button variant="outline" size="sm">
                  Open History / Correct
                </Button>
              </Link>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => setViewedSummary(null)}
              >
                Close Summary
              </Button>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 text-xs">
              <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-slate-500">Overall</p>
                <p className="text-base font-bold mt-0.5">
                  {summaryData.projection.percentage !== null
                    ? `${summaryData.projection.percentage}%`
                    : "No data"}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-slate-500">Present</p>
                <p className="text-base font-bold text-emerald-600 mt-0.5">
                  {summaryData.present}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-slate-500">Absent</p>
                <p className="text-base font-bold text-red-600 mt-0.5">
                  {summaryData.absent}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-slate-500">Unmarked</p>
                <p className="text-base font-bold text-amber-600 mt-0.5">
                  {summaryData.unmarkedEnded}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-slate-500">Extra / Cancelled</p>
                <p className="text-base font-bold mt-0.5">
                  {summaryData.extraCount} / {summaryData.cancelled}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-slate-500">Holidays</p>
                <p className="text-base font-bold mt-0.5">
                  {viewedSummary.holidays.length}
                </p>
              </div>
            </div>

            {summaryData.subjects.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-y border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3 font-medium">
                        Class / Subject
                      </th>
                      <th className="py-2 px-3 font-medium">
                        Present
                      </th>
                      <th className="py-2 px-3 font-medium">
                        Absent
                      </th>
                      <th className="py-2 px-3 font-medium">
                        Unmarked
                      </th>
                      <th className="py-2 px-3 font-medium">
                        Cancelled
                      </th>
                      <th className="py-2 pl-3 font-medium text-right">
                        Percentage
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {summaryData.subjects.map((sub) => (
                      <tr key={sub.subjectId}>
                        <td className="py-2 pr-3 font-medium">
                          {sub.subjectName}
                        </td>
                        <td className="py-2 px-3">{sub.present}</td>
                        <td className="py-2 px-3">{sub.absent}</td>
                        <td className="py-2 px-3">{sub.unmarkedEnded}</td>
                        <td className="py-2 px-3">{sub.cancelled}</td>
                        <td className="py-2 pl-3 text-right font-semibold">
                          {sub.projection.percentage !== null
                            ? `${sub.projection.percentage}%`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {viewedSummary.auditLogs.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold mb-2">
                  Audit Trail ({viewedSummary.auditLogs.length})
                </p>

                <div className="space-y-1 max-h-36 overflow-y-auto text-xs text-slate-500">
                  {viewedSummary.auditLogs.map((log) => (
                    <p key={log.id}>
                      {log.createdAt.slice(0, 16).replace("T", " ")}
                      {" · "}
                      <strong>{log.action}</strong>
                      {log.reason ? ` — ${log.reason}` : ""}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Do not render an empty archived semester card. */}

      {archivedSemesters.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Past Semesters</CardTitle>
            <CardDescription>
              Archived records are preserved and corrections are audit logged.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <div className="space-y-2.5">
              {archivedSemesters.map((sem) => (
                <div
                  key={sem.id}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                >
                  <div>
                    <p className="font-medium text-sm">{sem.name}</p>
                    <p className="text-xs text-slate-500">
                      Started {formatReadableDate(sem.startDate)}
                      {sem.endedAt
                        ? ` · Ended ${formatReadableDate(
                            sem.endedAt.slice(0, 10)
                          )}`
                        : ""}
                    </p>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void openArchivedSemester(sem)}
                  >
                    View Summary &amp; Reports
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!busy) setCreateOpen(open);
        }}
      >
        <DialogContent>
          <DialogTitle>Start New Semester</DialogTitle>
          <DialogDescription>
            The administrator supplies the start date. The semester remains active
            until you end it.
          </DialogDescription>

          <form
            onSubmit={handleCreateSemester}
            className="mt-4 space-y-3.5"
          >
            <fieldset disabled={busy} className="space-y-3.5">
<div className="grid gap-3 sm:grid-cols-2">
<label>Department (short name)<Input required placeholder="e.g. IT" value={academicDepartment} onChange={e=>setAcademicDepartment(e.target.value.toUpperCase())}/></label>
<label>Course (short name)<Input required placeholder="e.g. BCA" value={academicCourse} onChange={e=>setAcademicCourse(e.target.value.toUpperCase())}/></label>
<label>Semester<select className="w-full rounded border bg-transparent p-2" value={academicSemester} onChange={e=>setAcademicSemester(Number(e.target.value))}>{Array.from({length:8},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}</select></label>
<label>Batch<select className="w-full rounded border bg-transparent p-2" value={academicBatch} onChange={e=>setAcademicBatch(e.target.value)}><option>A</option><option>B</option></select></label>
</div><p className="text-sm">Semester start date and timetable are supplied by the administrator.</p>
<div className="grid grid-cols-2 gap-3"><div><FieldLabel htmlFor="sem-target">
                    Target (%)
                  </FieldLabel>
                  <Input
                    id="sem-target"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={targetPercent}
                    onChange={(e) =>
                      setTargetPercent(Number(e.target.value))
                    }
                  />
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="sem-tz">
                  Semester timezone
                </FieldLabel>
                <Input
                  id="sem-tz"
                  required
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                />
              </div>

              <div>
                <FieldLabel>Additional weekly off days</FieldLabel>

                <div className="grid grid-cols-6 gap-1.5">
                  {DAYS.map((day) => {
                    const active = weeklyOffDays.includes(day.value);

                    return (
                      <button
                        key={day.value}
                        type="button"
                        aria-pressed={active}
                        disabled={!active && weeklyOffDays.length >= 6}
                        onClick={() => toggleWeeklyOff(day.value)}
                        className={`h-9 rounded-md border text-xs font-medium transition-colors disabled:opacity-40 ${
                          active
                            ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                            : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                        }`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? "Creating..." : "Create Semester"}
                </Button>
              </div>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={endConfirmOpen}
        onOpenChange={(open) => {
          if (!busy) setEndConfirmOpen(open);
        }}
      >
        <DialogContent>
          <DialogTitle>End {activeSemester?.name}?</DialogTitle>
          <DialogDescription>
            Ending a semester archives all timetable and attendance
            records, stops future reminders, and shows your final summary.
          </DialogDescription>

          <div className="mt-3 space-y-2.5">
            {pendingCount > 0 && (
              <Alert variant="warning">
                You have <strong>{pendingCount}</strong> pending offline
                mutation{pendingCount === 1 ? "" : "s"}.{" "}
                {isOnline
                  ? "We will sync them before archiving so nothing is lost."
                  : "Reconnect before ending your semester so local changes are saved."}
              </Alert>
            )}

            {(activeSummary?.unmarkedEnded ?? 0) > 0 && (
              <Alert variant="warning">
                There are <strong>{activeSummary?.unmarkedEnded}</strong>{" "}
                ended class
                {activeSummary?.unmarkedEnded === 1 ? "" : "es"} still
                Unmarked. They will remain Unmarked in your archived summary.
              </Alert>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setEndConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={busy || (pendingCount > 0 && !isOnline)}
                onClick={() => void handleEndActiveSemester()}
              >
                {busy ? "Archiving..." : "Confirm End Semester"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}