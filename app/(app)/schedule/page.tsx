"use client";

import * as React from "react";
import Link from "next/link";

import {
  AlertTriangle,
  Ban,
  CalendarDays,
  CalendarOff,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";

import { useAppData } from "@/components/providers/AppDataProvider";

import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  LifecycleBadge,
} from "@/components/ui/primitives";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

import {
  AddExtraClassDialog,
} from "@/components/domain/ClassActionModals";

import {
  canMarkAttendance,
  getOccurrenceLifecycle,
} from "@/features/attendance/calculations";

import {
  isDateExcludedByOffOrHoliday,
} from "@/features/timetable/schedule-engine";

import {
  addDaysToDateString,
  formatReadableDate,
  formatTimeDisplay,
  getTodayDateString,
} from "@/lib/dates/timezone";

import type {
  DatedClassOccurrence,
} from "@/lib/types/domain";

export default function SchedulePage() {
  const {
    profile,
    activeSemester,
    selectedSemester,
    selectSemesterId,
    weeklySlots,
    holidays,
    occurrences,
    attendanceRecords,
    syncState,
    markAttendanceAction,
    bulkMarkAttendanceAction,
    cancelOrRestoreAction,
    syncNow,
    dismissUndo,
  } = useAppData();

  const [now, setNow] = React.useState(() => new Date());

  React.useEffect(() => {
    const timer = window.setInterval(
      () => setNow(new Date()),
      30000
    );

    return () => window.clearInterval(timer);
  }, []);

  const activeSemesterId = activeSemester?.id;
  const selectedSemesterId = selectedSemester?.id;

  // Only the active semester can be managed here.
  // Archived semester corrections remain in History.
  React.useEffect(() => {
    if (
      activeSemesterId &&
      selectedSemesterId !== activeSemesterId
    ) {
      selectSemesterId(activeSemesterId);
    }
  }, [
    activeSemesterId,
    selectedSemesterId,
    selectSemesterId,
  ]);

  const timezone =
    activeSemester?.timezone ??
    profile?.timezone ??
    "UTC";

  const todayStr = getTodayDateString(timezone, now);

  const defaultDate =
    activeSemester && todayStr < activeSemester.startDate
      ? activeSemester.startDate
      : todayStr;

  const [chosenDate, setSelectedDate] =
    React.useState(defaultDate);

  const [previousDefaultDate, setPreviousDefaultDate] =
    React.useState(defaultDate);

  // Automatically move to the new day at midnight.
  if (previousDefaultDate !== defaultDate) {
    setPreviousDefaultDate(defaultDate);
    setSelectedDate(defaultDate);
  }

  const selectedDate =
    activeSemester && chosenDate < activeSemester.startDate
      ? activeSemester.startDate
      : chosenDate;

  const [extraOpen, setExtraOpen] =
    React.useState(false);

  const [bulkOverwriteConfirm, setBulkOverwriteConfirm] =
    React.useState<{
      status: "present" | "absent";
      alreadyMarkedCount: number;
      classDate: string;
    } | null>(null);

  const [cancelTarget, setCancelTarget] =
    React.useState<DatedClassOccurrence | null>(null);

  const [cancelReason, setCancelReason] =
    React.useState("");

  const [actionError, setActionError] =
    React.useState<string | null>(null);

  const [busy, setBusy] = React.useState(false);

  const actionInFlight = React.useRef(false);
  const [editingDate, setEditingDate] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Record<string, { status: "present" | "absent" | "unmarked" | "cancelled"; reason?: string }>>({});

  const timeFmt = profile?.timeFormat ?? "12h";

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

  const dayOccurrences = React.useMemo(
    () =>
      occurrences
        .filter(
          (occ) =>
            occ.semesterId === activeSemesterId &&
            occ.classDate === selectedDate &&
            !occ.deletedAt
        )
        .sort((a, b) =>
          a.startTime.localeCompare(b.startTime)
        ),
    [occurrences, activeSemesterId, selectedDate]
  );

  const endedEligibleOnDate = React.useMemo(
    () =>
      dayOccurrences.filter(
        (occ) => canMarkAttendance(occ, now).allowed
      ),
    [dayOccurrences, now]
  );

  const unmarkedEndedOnDate = React.useMemo(
    () =>
      endedEligibleOnDate.filter(
        (occ) =>
          (attMap.get(occ.id) ?? "unmarked") === "unmarked"
      ),
    [endedEligibleOnDate, attMap]
  );

  const markedOnDateCount =
    endedEligibleOnDate.length -
    unmarkedEndedOnDate.length;

  const dateLocked = dayOccurrences.length > 0 && dayOccurrences.every(occ => occ.status !== "scheduled" || (canMarkAttendance(occ, now).allowed && (attMap.get(occ.id) ?? "unmarked") !== "unmarked"));
  const editing = editingDate === selectedDate;
  const readOnly = dateLocked && !editing;
  React.useEffect(() => { if (dateLocked) dismissUndo(); }, [dateLocked]); // Clear the last quick undo when the day is completed.

  const dayExclusion = activeSemester
    ? isDateExcludedByOffOrHoliday(
        selectedDate,
        activeSemester.weeklyOffDays,
        holidays
      )
    : {
        excluded: false,
        reason: null,
      };

  function changeDate(date: string) {
    if (!date || actionInFlight.current || editing) return;

    if (
      activeSemester &&
      date < activeSemester.startDate
    ) {
      return;
    }

    setSelectedDate(date);
    setActionError(null);
    setBulkOverwriteConfirm(null);
    setCancelTarget(null);
  }

  // Reuse existing offline-safe provider actions.
  // Prevent duplicate clicks while a mutation is being queued.
  async function runAction(
    action: () => Promise<void>
  ): Promise<boolean> {
    if (actionInFlight.current) return false;

    if (
      !activeSemester ||
      selectedSemester?.id !== activeSemester.id
    ) {
      setActionError(
        "The active semester is not ready. Please try again."
      );

      return false;
    }

    actionInFlight.current = true;
    setBusy(true);
    setActionError(null);

    try {
      await action();
      return true;
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to update this class."
      );

      return false;
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  }

  async function markClass(
    occurrence: DatedClassOccurrence,
    status: "present" | "absent" | "unmarked"
  ) {
    if (readOnly) return;
    if (editing) { setDraft(previous => ({ ...previous, [occurrence.id]: { status } })); return; }
    const eligibility = canMarkAttendance(
      occurrence,
      new Date()
    );

    if (!eligibility.allowed) {
      setActionError(
        eligibility.reason ??
          "Attendance cannot be marked for this class."
      );

      return;
    }

    await runAction(() =>
      markAttendanceAction({
        occurrenceId: occurrence.id,
        status,
        previousStatus:
          attMap.get(occurrence.id) ?? "unmarked",
      })
    );
  }

  async function handleBulkAction(
    status: "present" | "absent"
  ) {
    if (
      actionInFlight.current || readOnly || editing ||
      endedEligibleOnDate.length === 0
    ) {
      return;
    }

    setActionError(null);

    if (
      unmarkedEndedOnDate.length === 0 &&
      markedOnDateCount > 0
    ) {
      setBulkOverwriteConfirm({
        status,
        alreadyMarkedCount: markedOnDateCount,
        classDate: selectedDate,
      });

      return;
    }

    await runAction(() =>
      bulkMarkAttendanceAction({
        classDate: selectedDate,
        status,
        overwriteExisting: false,
      })
    );
  }

  async function confirmBulkOverwrite() {
    if (!bulkOverwriteConfirm) return;

    const target = bulkOverwriteConfirm;

    const success = await runAction(() =>
      bulkMarkAttendanceAction({
        classDate: target.classDate,
        status: target.status,
        overwriteExisting: true,
      })
    );

    if (success) {
      setBulkOverwriteConfirm(null);
    }
  }

  async function confirmCancelClass() {
    if (!cancelTarget || readOnly) return;
    if (editing) {
      setDraft(previous => ({ ...previous, [cancelTarget.id]: { status: "cancelled", reason: cancelReason.trim() || undefined } }));
      setCancelTarget(null); setCancelReason(""); return;
    }

    const occurrenceId = cancelTarget.id;

    const success = await runAction(() =>
      cancelOrRestoreAction({
        occurrenceId,
        action: "cancel",
        reason: cancelReason.trim() || undefined,
      })
    );

    if (success) {
      setCancelTarget(null);
      setCancelReason("");
    }
  }

  async function restoreClass(
    occurrence: DatedClassOccurrence
  ) {
    if (readOnly) return;
    if (editing) { setDraft(previous => ({ ...previous, [occurrence.id]: { status: attMap.get(occurrence.id) ?? "unmarked" } })); return; }
    await runAction(() =>
      cancelOrRestoreAction({
        occurrenceId: occurrence.id,
        action: "restore",
      })
    );
  }

  async function saveEdits() {
    const success = await runAction(async () => {
      for (const occ of dayOccurrences) {
        const change = draft[occ.id];
        if (!change) continue;
        if (change.status === "cancelled") {
          if (occ.status !== "cancelled") await cancelOrRestoreAction({ occurrenceId: occ.id, action: "cancel", reason: change.reason });
        } else {
          if (occ.status === "cancelled") await cancelOrRestoreAction({ occurrenceId: occ.id, action: "restore" });
          if (change.status !== (attMap.get(occ.id) ?? "unmarked")) await markAttendanceAction({ occurrenceId: occ.id, status: change.status, previousStatus: attMap.get(occ.id) ?? "unmarked" });
        }
      }
      await syncNow({ fresh: true });
      dismissUndo();
    });
    if (success) { setEditingDate(null); setDraft({}); }
  }

  if (!activeSemester) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-semibold tracking-tight">
          Schedule
        </h1>

        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <CalendarDays className="mx-auto h-10 w-10 text-indigo-600" />

            <h2 className="text-lg font-semibold">
              No active semester
            </h2>

            <p className="text-sm text-slate-500">
              Start a semester before managing daily classes.
            </p>

            <Link
              href="/semesters"
              className="inline-flex rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Start New Semester
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (selectedSemesterId !== activeSemesterId) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 py-10 text-sm text-slate-500"
      >
        <RefreshCw className="h-4 w-4 animate-spin" />
        Loading active semester...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Schedule heading and date controls */}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {activeSemester.name}
          </p>

          <h1 className="text-2xl font-semibold tracking-tight">
            Schedule
          </h1>

          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Manage your daily classes and attendance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Previous / selected / next date */}

          <div className="flex items-center rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              aria-label="Previous day"
              disabled={
                busy ||
                selectedDate <= activeSemester.startDate
              }
              onClick={() =>
                changeDate(
                  addDaysToDateString(selectedDate, -1)
                )
              }
              className="rounded-l-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <Input
              aria-label="Select schedule date"
              type="date"
              min={activeSemester.startDate}
              value={selectedDate}
              disabled={busy}
              onChange={(event) =>
                changeDate(event.target.value)
              }
              className="h-9 w-[135px] border-0 bg-transparent px-1.5 text-xs"
            />

            <button
              type="button"
              aria-label="Next day"
              disabled={busy}
              onClick={() =>
                changeDate(
                  addDaysToDateString(selectedDate, 1)
                )
              }
              className="rounded-r-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {selectedDate !== defaultDate && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => changeDate(defaultDate)}
            >
              Back to Today
            </Button>
          )}

          {/* Extra class management */}

          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => {
              setActionError(null);
              setExtraOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Extra Class
          </Button>
        </div>
      </div>

      {/* Offline-safe attendance controls */}

      {syncState === "offline" && (
        <Alert variant="warning">
          You are offline. Attendance and class changes are saved
          on this device and will sync when you reconnect.
        </Alert>
      )}

      {actionError && (
        <Alert variant="error">{actionError}</Alert>
      )}

      {/* Daily schedule */}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>Schedule for {formatReadableDate(selectedDate)}</CardTitle>
              {readOnly && <Button size="sm" variant="ghost" aria-label="Edit attendance" onClick={() => { setDraft({}); setEditingDate(selectedDate); }}><Pencil className="h-4 w-4" /></Button>}
            </div>

            <p className="mt-0.5 text-xs text-slate-500">
              {readOnly ? "Attendance completed. Tap edit to make changes." : editing ? "Review changes and save when finished." : "Attendance unlocks automatically once a class ends."}
            </p>
          </div>

          {/* Bulk attendance actions */}

          {endedEligibleOnDate.length > 0 && !readOnly && !editing && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void handleBulkAction("present")
                }
              >
                <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                Mark All Present
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void handleBulkAction("absent")
                }
              >
                <X className="h-3.5 w-3.5 text-red-600" />
                Mark All Absent
              </Button>
            </div>
          )}
        </CardHeader>

        <CardContent className="pt-4 space-y-3">
          {dayOccurrences.length === 0 ? (
            <div className="py-8 text-center space-y-2.5">
              {dayExclusion.excluded ? (
                <>
                  <CalendarOff className="mx-auto h-9 w-9 text-slate-400" />

                  <p className="text-sm font-medium">
                    {dayExclusion.reason === "weekly_off"
                      ? "Weekly Off Day"
                      : "Confirmed Holiday"}
                  </p>

                  <p className="text-xs text-slate-500">
                    Regular classes are excluded on this date.
                    You can still add an extra class if one was held.
                  </p>
                </>
              ) : weeklySlots.length === 0 ? (
                <>
                  <CalendarDays className="mx-auto h-9 w-9 text-slate-400" />

                  <p className="text-sm font-medium">
                    No timetable yet
                  </p>

                  <p className="text-xs text-slate-500">
                    Add your weekly classes to populate your schedule.
                  </p>

                  <Link
                    href="/timetable"
                    className="inline-flex rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    Set Up Timetable
                  </Link>
                </>
              ) : (
                <>
                  <Clock className="mx-auto h-9 w-9 text-slate-400" />

                  <p className="text-sm font-medium">
                    No classes available for this date
                  </p>

                  <p className="text-xs text-slate-500">
                    You can add an extra class if required.
                  </p>
                </>
              )}
            </div>
          ) : (
            <>
              {!readOnly && !editing && endedEligibleOnDate.length > 0 &&
                unmarkedEndedOnDate.length === 0 && (
                  <Alert variant="success">
                    All ended classes on{" "}
                    {formatReadableDate(selectedDate)} have
                    attendance marked.
                  </Alert>
                )}

              {dayOccurrences.map((occ) => {
                const change = editing ? draft[occ.id] : undefined;
                const currentAtt = change && change.status !== "cancelled" ? change.status : attMap.get(occ.id) ?? "unmarked";
                const displayedOcc = change ? { ...occ, status: (change.status === "cancelled" ? "cancelled" : "scheduled") as DatedClassOccurrence["status"] } : occ;

                const lifecycle = getOccurrenceLifecycle(
                  displayedOcc,
                  currentAtt,
                  now
                );

                const eligibility =
                  canMarkAttendance(displayedOcc, now);

                return (
                  <div
                    key={occ.id}
                    className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800"
                  >
                    {/* Class details */}

                    <div className="flex min-w-0 items-start gap-3">
                      <div
                        className="mt-1 h-9 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: occ.color || "#4f46e5",
                        }}
                      />

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold break-words">
                            {occ.subjectNameSnapshot}
                          </p>

                          <LifecycleBadge lifecycle={lifecycle} />

                          {occ.isExtra && (
                            <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                              Extra Class
                            </span>
                          )}

                          {occ.classType === "practical" && (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              Practical
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" />

                            {formatTimeDisplay(
                              occ.startTime,
                              timeFmt
                            )}
                            {" – "}
                            {formatTimeDisplay(
                              occ.endTime,
                              timeFmt
                            )}
                          </span>

                          {occ.room && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" />
                              {occ.room}
                            </span>
                          )}
                        </div>

                        {!eligibility.allowed &&
                          occ.status === "scheduled" && (
                            <p className="text-[11px] text-slate-400">
                              {eligibility.reason}
                            </p>
                          )}

                        {occ.status === "cancelled" &&
                          occ.cancelReason && (
                            <p className="text-[11px] text-slate-500">
                              Reason: {occ.cancelReason}
                            </p>
                          )}
                      </div>
                    </div>

                    {/* Attendance controls */}

                    {!readOnly && <div className="flex shrink-0 flex-nowrap items-center gap-1 [&>button]:min-w-0 [&>button]:px-2 sm:[&>button]:px-2.5">
                      {displayedOcc.status === "scheduled" && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant={
                              currentAtt === "present"
                                ? "success"
                                : "outline"
                            }
                            disabled={
                              busy || !eligibility.allowed
                            }
                            onClick={() =>
                              void markClass(occ, "present")
                            }
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span className="hidden min-[360px]:inline">Present</span>
                          </Button>

                          <Button
                            type="button"
                            size="sm"
                            variant={
                              currentAtt === "absent"
                                ? "danger"
                                : "outline"
                            }
                            disabled={
                              busy || !eligibility.allowed
                            }
                            onClick={() =>
                              void markClass(occ, "absent")
                            }
                          >
                            <X className="h-3.5 w-3.5" />
                            <span className="hidden min-[360px]:inline">Absent</span>
                          </Button>

                          {currentAtt !== "unmarked" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              title="Return to Unmarked"
                              aria-label="Return to Unmarked"
                              disabled={
                                busy || !eligibility.allowed
                              }
                              onClick={() =>
                                void markClass(occ, "unmarked")
                              }
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                          )}

                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            title="Cancel this class"
                            aria-label="Cancel this class"
                            disabled={busy}
                            onClick={() => {
                              setActionError(null);
                              setCancelTarget(occ);
                              setCancelReason("");
                            }}
                          >
                            <Ban className="h-3.5 w-3.5 text-slate-500" />
                          </Button>
                        </>
                      )}

                      {displayedOcc.status === "cancelled" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            void restoreClass(occ)
                          }
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restore Class
                        </Button>
                      )}
                    </div>}
                  </div>
                );
              })}
            </>
          )}
          {editing && <div className="flex justify-end gap-2 border-t pt-3 dark:border-slate-800"><Button variant="outline" disabled={busy} onClick={() => { setDraft({}); setEditingDate(null); }}>Discard</Button><Button disabled={busy} onClick={() => void saveEdits()}>{busy ? "Saving..." : "Save Changes"}</Button></div>}
        </CardContent>
      </Card>

      {/* Existing extra class dialog */}

      <AddExtraClassDialog
        open={extraOpen}
        onOpenChange={setExtraOpen}
        defaultDate={selectedDate}
      />

      {/* Bulk attendance overwrite confirmation */}

      <Dialog
        open={Boolean(bulkOverwriteConfirm)}
        onOpenChange={(open) => {
          if (!open && !actionInFlight.current) {
            setBulkOverwriteConfirm(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>
            Overwrite Existing Marks?
          </DialogTitle>

          <DialogDescription>
            All ended classes on{" "}
            {bulkOverwriteConfirm
              ? formatReadableDate(
                  bulkOverwriteConfirm.classDate
                )
              : ""}
            {" "}already have attendance recorded (
            {bulkOverwriteConfirm?.alreadyMarkedCount}{" "}
            {bulkOverwriteConfirm?.alreadyMarkedCount === 1
              ? "class"
              : "classes"}
            ). Do you want to overwrite them as{" "}
            <strong className="capitalize">
              {bulkOverwriteConfirm?.status}
            </strong>
            ?
          </DialogDescription>

          {actionError && (
            <div className="mt-3">
              <Alert variant="error">{actionError}</Alert>
            </div>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                setBulkOverwriteConfirm(null)
              }
            >
              Cancel
            </Button>

            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                void confirmBulkOverwrite()
              }
            >
              {busy ? "Saving..." : "Confirm Overwrite"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Cancel class confirmation */}

      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open && !actionInFlight.current) {
            setCancelTarget(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Cancel Class</DialogTitle>

          <DialogDescription>
            Cancel {cancelTarget?.subjectNameSnapshot} on{" "}
            {cancelTarget
              ? formatReadableDate(cancelTarget.classDate)
              : ""}
            ? Cancelled classes are excluded from attendance
            totals and can be restored.
          </DialogDescription>

          <div className="mt-3 space-y-3">
            {actionError && (
              <Alert variant="error">{actionError}</Alert>
            )}

            <Input
              aria-label="Cancellation reason"
              value={cancelReason}
              disabled={busy}
              onChange={(event) =>
                setCancelReason(event.target.value)
              }
              placeholder="Optional reason"
            />

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setCancelTarget(null)}
              >
                Keep Class
              </Button>

              <Button
                type="button"
                variant="danger"
                disabled={busy}
                onClick={() =>
                  void confirmCancelClass()
                }
              >
                <AlertTriangle className="h-4 w-4" />
                {busy ? "Cancelling..." : "Cancel Class"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}