"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Check,
  Edit3,
  RotateCcw,
  X,
  History,
  ArrowLeft,
} from "lucide-react";

import {
  useAppData,
} from "@/components/providers/AppDataProvider";

import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FieldLabel,
  Input,
  LifecycleBadge,
  SelectInput,
} from "@/components/ui/primitives";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

import {
  canMarkAttendance,
  getOccurrenceLifecycle,
} from "@/features/attendance/calculations";

import {
  formatReadableDate,
  formatTimeDisplay,
} from "@/lib/dates/timezone";

import type {
  AttendanceStatus,
  DatedClassOccurrence,
} from "@/lib/types/domain";

const PAGE_SIZE = 25;

type HistoryFilter =
  | "ALL"
  | "present"
  | "absent";

export default function HistoryPage() {
  return (
    <React.Suspense
      fallback={
        <p className="text-sm text-slate-500">
          Loading history...
        </p>
      }
    >
      <HistoryQuery />
    </React.Suspense>
  );
}

function HistoryQuery() {
  const searchParams = useSearchParams();

  // Preserve the existing pending-attendance
  // link from the Attendance page.
  const pendingOnly =
    searchParams?.get("unmarked") === "1";

  return (
    <HistoryContent
      key={pendingOnly ? "pending" : "history"}
      pendingOnly={pendingOnly}
    />
  );
}

function HistoryContent({
  pendingOnly,
}: {
  pendingOnly: boolean;
}) {
  const {
    profile,
    semesters,
    selectedSemester,
    selectSemesterId,
    occurrences,
    attendanceRecords,
    markAttendanceAction,
    cancelOrRestoreAction,
  } = useAppData();

  const timeFmt = profile?.timeFormat ?? "12h";

  const [now, setNow] =
    React.useState(() => new Date());

  const [subjectFilter, setSubjectFilter] =
    React.useState("ALL");

  const [dateFrom, setDateFrom] =
    React.useState("");

  const [dateTo, setDateTo] =
    React.useState("");

  const [stateFilter, setStateFilter] =
    React.useState<HistoryFilter>("ALL");

  const [historyTab, setHistoryTab] = React.useState<"attendance" | "cancelled">("attendance");
  const [restoreError, setRestoreError] = React.useState<string | null>(null);
  const [restoring, setRestoring] = React.useState(false);
  const restoreInFlight = React.useRef(false);

  const [page, setPage] =
    React.useState(1);

  const [editTarget, setEditTarget] =
    React.useState<DatedClassOccurrence | null>(
      null
    );

  const [editStatus, setEditStatus] =
    React.useState<AttendanceStatus>("present");

  const [editReason, setEditReason] =
    React.useState("");

  const [confirmArchived, setConfirmArchived] =
    React.useState(false);

  const [editSaving, setEditSaving] =
    React.useState(false);

  const [editError, setEditError] =
    React.useState<string | null>(null);

  const editInFlight = React.useRef(false);

  React.useEffect(() => {
    const timer = window.setInterval(
      () => setNow(new Date()),
      30000
    );

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const attMap = React.useMemo(
    () =>
      new Map(
        attendanceRecords.map((record) => [
          record.occurrenceId,
          record.status,
        ])
      ),
    [attendanceRecords]
  );

  // IMPORTANT:
  // The normal History page contains ONLY:
  // Present, Absent and Cancelled classes.
  //
  // Upcoming, in-progress, unmarked and
  // holiday-excluded records are not included.

  const historyOccurrences = React.useMemo(() => {
    return occurrences.filter((occ) => {
      if (occ.deletedAt) {
        return false;
      }

      if (
        !selectedSemester ||
        occ.semesterId !== selectedSemester.id
      ) {
        return false;
      }

      const attendanceStatus =
        attMap.get(occ.id) ?? "unmarked";

      const lifecycle =
        getOccurrenceLifecycle(
          occ,
          attendanceStatus,
          now
        );

      // Separate pending-attendance view.
      // Never mix pending classes into History.
      if (pendingOnly) {
        return lifecycle === "ended_unmarked";
      }

      return historyTab === "cancelled"
        ? lifecycle === "cancelled"
        : lifecycle === "present" || lifecycle === "absent";
    });
  }, [
    occurrences,
    selectedSemester,
    attMap,
    now,
    pendingOnly,
    historyTab,
  ]);

  // Subject filter contains only subjects
  // that have eligible records.

  const uniqueSubjects = React.useMemo(() => {
    return Array.from(
      new Set(
        historyOccurrences.map(
          (occ) => occ.subjectNameSnapshot
        )
      )
    ).sort();
  }, [historyOccurrences]);

  const effectiveSubjectFilter =
    uniqueSubjects.includes(subjectFilter)
      ? subjectFilter
      : "ALL";

  // Apply user-selected filters AFTER
  // excluding irrelevant class states.

  const filtered = React.useMemo(() => {
    return historyOccurrences
      .filter((occ) => {
        if (
          effectiveSubjectFilter !== "ALL" &&
          occ.subjectNameSnapshot !==
            effectiveSubjectFilter
        ) {
          return false;
        }

        if (
          dateFrom &&
          occ.classDate < dateFrom
        ) {
          return false;
        }

        if (
          dateTo &&
          occ.classDate > dateTo
        ) {
          return false;
        }

        if (
          !pendingOnly &&
          stateFilter !== "ALL"
        ) {
          const lifecycle =
            getOccurrenceLifecycle(
              occ,
              attMap.get(occ.id) ?? "unmarked",
              now
            );

          return lifecycle === stateFilter;
        }

        return true;
      })
      .sort((a, b) => {
        if (a.classDate !== b.classDate) {
          return b.classDate.localeCompare(
            a.classDate
          );
        }

        return b.startTime.localeCompare(
          a.startTime
        );
      });
  }, [
    historyOccurrences,
    effectiveSubjectFilter,
    dateFrom,
    dateTo,
    stateFilter,
    attMap,
    now,
    pendingOnly,
  ]);

  // Keep pagination valid when records
  // disappear after an attendance correction.

  const totalPages = Math.max(
    1,
    Math.ceil(filtered.length / PAGE_SIZE)
  );

  const currentPage = Math.min(
    Math.max(page, 1),
    totalPages
  );

  const paginated = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const isArchived =
    selectedSemester?.status === "archived";

  async function restoreCancelled(occ: DatedClassOccurrence) {
    if (restoreInFlight.current || isArchived || occ.status !== "cancelled") return;
    if (!window.confirm("Restore this class to your daily schedule?")) return;
    restoreInFlight.current = true; setRestoring(true); setRestoreError(null);
    try { await cancelOrRestoreAction({occurrenceId:occ.id,action:"restore"}); }
    catch(error) {setRestoreError(error instanceof Error ? error.message : "Unable to restore class.");}
    finally {restoreInFlight.current=false;setRestoring(false);}
  }

  function openEditDialog(
    occurrence: DatedClassOccurrence
  ) {
    const currentStatus =
      attMap.get(occurrence.id) ?? "unmarked";

    setEditTarget(occurrence);
    setEditStatus(currentStatus);
    setEditReason("");
    setConfirmArchived(false);
    setEditError(null);
  }

  function closeEditDialog() {
    if (editInFlight.current) return;

    setEditTarget(null);
    setEditError(null);
  }

  async function saveAttendanceEdit() {
    if (
      !editTarget ||
      editInFlight.current
    ) {
      return;
    }

    if (isArchived && !confirmArchived) {
      return;
    }

    const eligibility =
      canMarkAttendance(
        editTarget,
        new Date()
      );

    if (!eligibility.allowed) {
      setEditError(
        eligibility.reason ??
          "This attendance record cannot be edited."
      );

      return;
    }

    editInFlight.current = true;

    setEditSaving(true);
    setEditError(null);

    try {
      const previousStatus =
        attMap.get(editTarget.id) ?? "unmarked";

      await markAttendanceAction({
        occurrenceId: editTarget.id,
        status: editStatus,
        previousStatus,
        reason:
          editReason.trim() || undefined,
        allowArchivedCorrection: isArchived,
      });

      setEditTarget(null);
    } catch (error) {
      setEditError(
        error instanceof Error
          ? error.message
          : "Failed to update attendance."
      );
    } finally {
      editInFlight.current = false;
      setEditSaving(false);
    }
  }

  return (
    <div className="space-y-5">

      {/* Page heading */}

      <div>
        {pendingOnly && (
          <Link
            href="/history"
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to History
          </Link>
        )}

        <h1 className="text-2xl font-semibold tracking-tight">
          {pendingOnly
            ? "Pending Attendance"
            : "History"}
        </h1>

        <p className="text-sm text-slate-500 dark:text-slate-400">
          {pendingOnly
            ? "Mark attendance for classes that have already ended."
            : "View your recorded attendance and cancelled classes. Historical class snapshots preserve original subject names and timings."}
        </p>
      </div>

      {!pendingOnly && <div role="group" aria-label="History category" className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900">{([{id:"attendance",label:"Present / Absent"},{id:"cancelled",label:"Cancelled Classes"}] as const).map(tab=><button key={tab.id} type="button" aria-pressed={historyTab===tab.id} onClick={()=>{setHistoryTab(tab.id);setStateFilter("ALL");setSubjectFilter("ALL");setPage(1);setRestoreError(null);}} className={"min-w-0 rounded-lg px-2 py-2.5 text-sm font-medium transition-colors "+(historyTab===tab.id?"bg-indigo-600 text-white":"text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800")}>{tab.label}</button>)}</div>}
      {restoreError && <Alert variant="error">{restoreError}</Alert>}

      {/* Archived semester notice */}

      {isArchived && (
        <Alert variant="info">
          Viewing archived semester{" "}
          <strong>
            {selectedSemester?.name}
          </strong>{" "}
          (read-only default). Explicit edits
          require confirmation and are recorded
          in the audit trail.
        </Alert>
      )}

      {/* Filters */}

      <Card>
        <CardContent
          className={`pt-4 grid gap-3 sm:grid-cols-2 ${
            pendingOnly || historyTab === "cancelled"
              ? "lg:grid-cols-4"
              : "lg:grid-cols-5"
          }`}
        >

          <div>
            <FieldLabel htmlFor="hist-sem">
              Semester
            </FieldLabel>

            <SelectInput
              id="hist-sem"
              value={selectedSemester?.id ?? ""}
              onChange={(event) => {
                selectSemesterId(
                  event.target.value || null
                );

                setSubjectFilter("ALL");
                setPage(1);
              }}
            >
              {semesters.length === 0 && (
                <option value="">
                  No semesters
                </option>
              )}

              {semesters.map((semester) => (
                <option
                  key={semester.id}
                  value={semester.id}
                >
                  {semester.name} ({semester.status})
                </option>
              ))}
            </SelectInput>
          </div>

          <div>
            <FieldLabel htmlFor="hist-subj">
              Subject / class
            </FieldLabel>

            <SelectInput
              id="hist-subj"
              value={effectiveSubjectFilter}
              onChange={(event) => {
                setSubjectFilter(
                  event.target.value
                );

                setPage(1);
              }}
            >
              <option value="ALL">
                All classes
              </option>

              {uniqueSubjects.map((subject) => (
                <option
                  key={subject}
                  value={subject}
                >
                  {subject}
                </option>
              ))}
            </SelectInput>
          </div>

          {!pendingOnly && historyTab === "attendance" && (
            <div>
              <FieldLabel htmlFor="hist-state">
                Status / Filter
              </FieldLabel>

              <SelectInput
                id="hist-state"
                value={stateFilter}
                onChange={(event) => {
                  setStateFilter(
                    event.target.value as HistoryFilter
                  );

                  setPage(1);
                }}
              >
                <option value="ALL">
                  All records
                </option>

                <option value="present">
                  Present
                </option>

                <option value="absent">
                  Absent
                </option>


              </SelectInput>
            </div>
          )}

          <div>
            <FieldLabel htmlFor="hist-from">
              From date
            </FieldLabel>

            <Input
              id="hist-from"
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(event) => {
                setDateFrom(event.target.value);
                setPage(1);
              }}
            />
          </div>

          <div>
            <FieldLabel htmlFor="hist-to">
              To date
            </FieldLabel>

            <Input
              id="hist-to"
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(event) => {
                setDateTo(event.target.value);
                setPage(1);
              }}
            />
          </div>

        </CardContent>
      </Card>

      {/* History table */}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-medium text-slate-500">
            Showing {paginated.length} of{" "}
            {filtered.length} record
            {filtered.length === 1 ? "" : "s"}
          </CardTitle>
        </CardHeader>

        <CardContent className="p-0">

          {paginated.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 px-5 py-12 text-center">

              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800">
                <History className="h-7 w-7 text-slate-400" />
              </div>

              <p className="text-sm font-semibold">
                {pendingOnly
                  ? "No pending attendance"
                  : historyOccurrences.length === 0
                    ? historyTab === "cancelled" ? "No cancelled classes" : "No attendance history yet"
                    : "No matching records"}
              </p>

              <p className="max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {pendingOnly
                  ? "There are no ended, unmarked classes matching your filters."
                  : historyOccurrences.length === 0
                    ? historyTab === "cancelled" ? "Cancelled classes will appear here." : "Classes will appear here after you mark them Present or Absent."
                    : "Try changing your subject, status or date filters."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">

                <thead className="border-y border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                  <tr>
                    <th className="px-4 py-3 font-medium">
                      Subject / Class
                    </th>

                    <th className="px-4 py-3 font-medium">
                      Date
                    </th>

                    <th className="px-4 py-3 font-medium">
                      Actual Timing
                    </th>

                    <th className="px-4 py-3 font-medium">
                      Status
                    </th>

                    <th className="px-4 py-3 font-medium text-right">
                      {historyTab === "cancelled" && !pendingOnly ? "Restore" : "Edit"}
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">

                  {paginated.map((occ) => {
                    const currentAtt =
                      attMap.get(occ.id) ??
                      "unmarked";

                    const lifecycle =
                      getOccurrenceLifecycle(
                        occ,
                        currentAtt,
                        now
                      );

                    const eligible =
                      canMarkAttendance(
                        occ,
                        now
                      );

                    return (
                      <tr
                        key={occ.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >

                        <td className="px-4 py-3 font-medium">
                          <div className="flex items-center gap-2">

                            <span>
                              {occ.subjectNameSnapshot}
                            </span>

                            {occ.isExtra && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                Extra
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatReadableDate(
                            occ.classDate
                          )}
                        </td>

                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatTimeDisplay(
                            occ.startTime,
                            timeFmt
                          )}
                          –
                          {formatTimeDisplay(
                            occ.endTime,
                            timeFmt
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <LifecycleBadge
                            lifecycle={lifecycle}
                          />
                        </td>

                        <td className="px-4 py-3 text-right">

                          {lifecycle === "cancelled" && !isArchived ? (
                            <Button size="sm" variant="outline" disabled={restoring} aria-label={`Restore ${occ.subjectNameSnapshot} on ${occ.classDate}`} onClick={()=>void restoreCancelled(occ)}><RotateCcw className="h-3.5 w-3.5" />Restore</Button>
                          ) : eligible.allowed ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit attendance for ${occ.subjectNameSnapshot} on ${occ.classDate}`}
                              onClick={() =>
                                openEditDialog(occ)
                              }
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">
                              —
                            </span>
                          )}

                        </td>
                      </tr>
                    );
                  })}

                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}

          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">

              <span>
                Page {currentPage} of {totalPages}
              </span>

              <div className="flex gap-2">

                <Button
                  size="sm"
                  variant="outline"
                  disabled={currentPage <= 1}
                  onClick={() =>
                    setPage(
                      Math.max(1, currentPage - 1)
                    )
                  }
                >
                  Previous
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    currentPage >= totalPages
                  }
                  onClick={() =>
                    setPage(
                      Math.min(
                        totalPages,
                        currentPage + 1
                      )
                    )
                  }
                >
                  Next
                </Button>

              </div>
            </div>
          )}

        </CardContent>
      </Card>

      {/* Attendance correction dialog */}

      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) closeEditDialog();
        }}
      >
        <DialogContent>

          <DialogTitle>
            {isArchived
              ? "Correct Archived Attendance"
              : "Edit Attendance"}
          </DialogTitle>

          <DialogDescription>
            {editTarget?.subjectNameSnapshot}
            {" · "}
            {editTarget
              ? formatReadableDate(
                  editTarget.classDate
                )
              : ""}
            {" "}
            (
            {editTarget
              ? `${formatTimeDisplay(
                  editTarget.startTime,
                  timeFmt
                )}–${formatTimeDisplay(
                  editTarget.endTime,
                  timeFmt
                )}`
              : ""}
            )
          </DialogDescription>

          <div className="mt-4 space-y-4">

            {editError && (
              <Alert variant="error">
                {editError}
              </Alert>
            )}

            <div className="flex flex-wrap gap-2">

              <Button
                variant={
                  editStatus === "present"
                    ? "success"
                    : "outline"
                }
                size="sm"
                disabled={editSaving}
                onClick={() =>
                  setEditStatus("present")
                }
              >
                <Check className="h-3.5 w-3.5" />
                Present
              </Button>

              <Button
                variant={
                  editStatus === "absent"
                    ? "danger"
                    : "outline"
                }
                size="sm"
                disabled={editSaving}
                onClick={() =>
                  setEditStatus("absent")
                }
              >
                <X className="h-3.5 w-3.5" />
                Absent
              </Button>

              <Button
                variant={
                  editStatus === "unmarked"
                    ? "secondary"
                    : "outline"
                }
                size="sm"
                disabled={editSaving}
                onClick={() =>
                  setEditStatus("unmarked")
                }
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Unmarked
              </Button>

            </div>

            {editStatus === "unmarked" &&
              !pendingOnly && (
                <Alert variant="info">
                  Resetting this class to Unmarked
                  will remove it from History.
                  You can mark it again from
                  Pending Attendance.
                </Alert>
              )}

            <div>
              <FieldLabel htmlFor="edit-reason">
                Correction note{" "}
                {isArchived
                  ? "(recommended for audit log)"
                  : "(optional)"}
              </FieldLabel>

              <Input
                id="edit-reason"
                value={editReason}
                disabled={editSaving}
                onChange={(event) =>
                  setEditReason(
                    event.target.value
                  )
                }
                placeholder="e.g. Medical leave approved"
              />
            </div>

            {isArchived && (
              <Alert variant="warning">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">

                  <input
                    type="checkbox"
                    checked={confirmArchived}
                    disabled={editSaving}
                    onChange={(event) =>
                      setConfirmArchived(
                        event.target.checked
                      )
                    }
                  />

                  <span>
                    Confirm modifying an archived
                    semester record (logged in
                    audit trail).
                  </span>

                </label>
              </Alert>
            )}

            <div className="flex justify-end gap-2">

              <Button
                variant="outline"
                disabled={editSaving}
                onClick={closeEditDialog}
              >
                Cancel
              </Button>

              <Button
                disabled={
                  editSaving ||
                  (
                    isArchived &&
                    !confirmArchived
                  )
                }
                onClick={() =>
                  void saveAttendanceEdit()
                }
              >
                {editSaving
                  ? "Saving..."
                  : "Save Change"}
              </Button>

            </div>
          </div>
        </DialogContent>
      </Dialog>

    </div>
  );
}