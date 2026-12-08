"use client";

import * as React from "react";
import Link from "next/link";

import {
  AlertTriangle,
  Ban,
  CalendarDays,
  CalendarOff,
  ChartNoAxesCombined,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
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
  computeAttendanceSummary,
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

export default function TodayPage() {
  const {
    profile,
    activeSemester,
    weeklySlots,
    holidays,
    occurrences,
    attendanceRecords,
    syncState,
    markAttendanceAction,
    bulkMarkAttendanceAction,
    cancelOrRestoreAction,
  } = useAppData();

  const [now, setNow] = React.useState(
    () => new Date()
  );

  React.useEffect(() => {
    const id = setInterval(
      () => setNow(new Date()),
      30000
    );

    return () => clearInterval(id);
  }, []);

  const tz =
    activeSemester?.timezone ??
    profile?.timezone ??
    "UTC";

  const todayStr = getTodayDateString(tz, now);

  const [selectedDate, setSelectedDate] =
    React.useState<string>(todayStr);

  const [previousToday, setPreviousToday] =
    React.useState(todayStr);

  // Reset the date when the local day changes,
  // while preserving manual date navigation.

  if (previousToday !== todayStr) {
    setPreviousToday(todayStr);
    setSelectedDate(todayStr);
  }

  const [extraOpen, setExtraOpen] =
    React.useState(false);

  const [bulkOverwriteConfirm, setBulkOverwriteConfirm] =
    React.useState<{
      status: "present" | "absent";
      alreadyMarkedCount: number;
    } | null>(null);

  const [cancelTarget, setCancelTarget] =
    React.useState<DatedClassOccurrence | null>(
      null
    );

  const [cancelReason, setCancelReason] =
    React.useState("");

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

  const summary = React.useMemo(() => {
    if (!activeSemester) return null;

    return computeAttendanceSummary(
      occurrences,
      attendanceRecords,
      activeSemester.targetPercent,
      now
    );
  }, [
    activeSemester,
    occurrences,
    attendanceRecords,
    now,
  ]);

  const dayOccurrences = React.useMemo(
    () =>
      occurrences
        .filter(
          (occurrence) =>
            occurrence.classDate === selectedDate &&
            !occurrence.deletedAt
        )
        .sort((a, b) =>
          a.startTime.localeCompare(b.startTime)
        ),
    [occurrences, selectedDate]
  );

  const nextUpcomingToday = React.useMemo(() => {
    const nowMs = now.getTime();

    return occurrences
      .filter(
        (occurrence) =>
          occurrence.classDate === todayStr &&
          occurrence.status === "scheduled" &&
          !occurrence.deletedAt &&
          new Date(
            occurrence.endsAtUtc
          ).getTime() > nowMs
      )
      .sort((a, b) =>
        a.startsAtUtc.localeCompare(b.startsAtUtc)
      )[0];
  }, [occurrences, todayStr, now]);

  const endedEligibleOnDate = React.useMemo(
    () =>
      dayOccurrences.filter(
        (occurrence) =>
          canMarkAttendance(occurrence, now).allowed
      ),
    [dayOccurrences, now]
  );

  const unmarkedEndedOnDate = React.useMemo(
    () =>
      endedEligibleOnDate.filter(
        (occurrence) =>
          (attMap.get(occurrence.id) ?? "unmarked") ===
          "unmarked"
      ),
    [endedEligibleOnDate, attMap]
  );

  const markedOnDateCount =
    endedEligibleOnDate.length -
    unmarkedEndedOnDate.length;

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

  // ==========================================
  // DAILY ATTENDANCE PROGRESS
  // ==========================================
  //
  // Count only scheduled classes belonging
  // to the active semester and selected date.
  //
  // Cancelled, holiday-excluded and deleted
  // classes do not contribute to progress.
  //
  // Present and Absent both count as completed
  // attendance marking.

  const dailyProgress = React.useMemo(() => {
    const eligibleClasses = activeSemester
      ? dayOccurrences.filter(
          (occurrence) =>
            occurrence.semesterId === activeSemester.id &&
            occurrence.status === "scheduled" &&
            !occurrence.deletedAt
        )
      : [];

    let present = 0;
    let absent = 0;

    for (const occurrence of eligibleClasses) {
      const status =
        attMap.get(occurrence.id) ?? "unmarked";

      if (status === "present") {
        present++;
      } else if (status === "absent") {
        absent++;
      }
    }

    const total = eligibleClasses.length;
    const marked = present + absent;

    const remaining = Math.max(
      0,
      total - marked
    );

    const percentage =
      total > 0
        ? Math.round((marked / total) * 100)
        : 0;

    return {
      total,
      present,
      absent,
      marked,
      remaining,
      percentage,
      completed:
        total > 0 && remaining === 0,
    };
  }, [
    activeSemester,
    dayOccurrences,
    attMap,
  ]);

  // Empty state: No active semester.

  if (!activeSemester) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          Today
        </h1>

        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <CalendarDays className="mx-auto h-10 w-10 text-indigo-600" />

            <h2 className="text-lg font-semibold">
              No active semester
            </h2>

            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Start a semester to organize your weekly
              timetable, track daily attendance, and
              manage holidays.
            </p>

            <Link href="/semesters">
              <Button className="mt-2">
                Start New Semester
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  async function handleBulkAction(
    status: "present" | "absent"
  ) {
    if (
      unmarkedEndedOnDate.length === 0 &&
      markedOnDateCount > 0
    ) {
      setBulkOverwriteConfirm({
        status,
        alreadyMarkedCount: markedOnDateCount,
      });

      return;
    }

    await bulkMarkAttendanceAction({
      classDate: selectedDate,
      status,
      overwriteExisting: false,
    });
  }

  return (
    <div className="space-y-5">

      {/* ======================================
          HEADER ROW
      ====================================== */}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {activeSemester.name}
          </p>

          <h1 className="text-2xl font-semibold tracking-tight">
            {selectedDate === todayStr
              ? `Today · ${formatReadableDate(todayStr)}`
              : formatReadableDate(selectedDate)}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">

            <button
              type="button"
              aria-label="Previous day"
              onClick={() =>
                setSelectedDate((date) =>
                  date > activeSemester.startDate
                    ? addDaysToDateString(date, -1)
                    : date
                )
              }
              disabled={
                selectedDate <= activeSemester.startDate
              }
              className="p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40 rounded-l-lg dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <Input
              aria-label="Select schedule date"
              type="date"
              min={activeSemester.startDate}
              value={selectedDate}
              onChange={(event) =>
                setSelectedDate(event.target.value)
              }
              className="h-9 border-0 bg-transparent text-xs w-[135px] px-1.5"
            />

            <button
              type="button"
              aria-label="Next day"
              onClick={() =>
                setSelectedDate((date) =>
                  addDaysToDateString(date, 1)
                )
              }
              className="p-2 text-slate-600 hover:bg-slate-100 rounded-r-lg dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {selectedDate !== todayStr && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setSelectedDate(todayStr)
              }
            >
              Back to Today
            </Button>
          )}

          <Button
            size="sm"
            onClick={() => setExtraOpen(true)}
          >
            <Plus className="h-4 w-4" />
            Extra Class
          </Button>
        </div>
      </div>

      {/* ======================================
          TOP METRICS GRID
      ====================================== */}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">

        {/* Card 1: Overall Attendance */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Overall Attendance
            </CardTitle>
          </CardHeader>

          <CardContent>
            {summary?.projection.percentage !== null &&
            summary ? (
              <div>
                <p className="text-2xl font-bold">
                  {summary.projection.percentage}%
                </p>

                <p className="text-xs text-slate-500 mt-1">
                  {summary.present} Present ·{" "}
                  {summary.absent} Absent (Target{" "}
                  {activeSemester.targetPercent}%)
                </p>
              </div>
            ) : (
              <div>
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No attendance recorded
                </p>

                <p className="text-xs text-slate-500 mt-1">
                  Target: {activeSemester.targetPercent}%
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Card 2: Ended and Unmarked */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Ended &amp; Unmarked
            </CardTitle>
          </CardHeader>

          <CardContent>
            <p className="text-2xl font-bold text-amber-600 dark:text-amber-400">
              {summary?.unmarkedEnded ?? 0}
            </p>

            <p className="text-xs text-slate-500 mt-1">
              {summary && summary.unmarkedEnded > 0
                ? "Ended classes awaiting your mark"
                : "All ended classes are marked"}
            </p>
          </CardContent>
        </Card>

        {/* Card 3: Next Class Today */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Next Class Today
            </CardTitle>
          </CardHeader>

          <CardContent>
            {nextUpcomingToday ? (
              <div>
                <p className="text-base font-semibold truncate">
                  {nextUpcomingToday.subjectNameSnapshot}
                </p>

                <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0" />

                  {formatTimeDisplay(
                    nextUpcomingToday.startTime,
                    timeFmt
                  )}

                  {nextUpcomingToday.room
                    ? ` · ${nextUpcomingToday.room}`
                    : ""}
                </p>
              </div>
            ) : (
              <div>
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No upcoming classes
                </p>

                <p className="text-xs text-slate-500 mt-1">
                  Rest of today is clear
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ====================================
            Card 4: Today's Progress
            Replaces Low-Attendance Alert
        ==================================== */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              {selectedDate === todayStr
                ? "Today's Progress"
                : "Daily Progress"}
            </CardTitle>
          </CardHeader>

          <CardContent>
            {dailyProgress.total > 0 ? (
              <div className="space-y-2.5">

                <div className="flex items-center justify-between gap-2">

                  <div className="flex items-baseline gap-1.5">
                    <span
                      className={`text-2xl font-bold tabular-nums ${
                        dailyProgress.completed
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-indigo-600 dark:text-indigo-400"
                      }`}
                    >
                      {dailyProgress.marked}
                    </span>

                    <span className="text-base font-medium tabular-nums text-slate-400">
                      / {dailyProgress.total}
                    </span>
                  </div>

                  {dailyProgress.completed ? (
                    <CheckCheck
                      aria-hidden="true"
                      className="h-6 w-6 text-emerald-600 dark:text-emerald-400"
                    />
                  ) : (
                    <ChartNoAxesCombined
                      aria-hidden="true"
                      className="h-6 w-6 text-indigo-500 dark:text-indigo-400"
                    />
                  )}
                </div>

                {/* Attendance marking progress bar */}

                <div
                  role="progressbar"
                  aria-label="Daily attendance marking progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={dailyProgress.percentage}
                  aria-valuetext={`${dailyProgress.marked} of ${dailyProgress.total} classes marked`}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                >
                  <div
                    className={`h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none ${
                      dailyProgress.completed
                        ? "bg-emerald-500"
                        : "bg-indigo-500 dark:bg-indigo-400"
                    }`}
                    style={{
                      width: `${dailyProgress.percentage}%`,
                    }}
                  />
                </div>

                {/* Attendance breakdown */}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium">

                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {dailyProgress.present} Present
                  </span>

                  <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                    {dailyProgress.absent} Absent
                  </span>

                  {dailyProgress.remaining > 0 && (
                    <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                      {dailyProgress.remaining} Remaining
                    </span>
                  )}
                </div>

                <p
                  className={`text-[11px] ${
                    dailyProgress.completed
                      ? "font-medium text-emerald-600 dark:text-emerald-400"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {dailyProgress.completed
                    ? "All attendance marked"
                    : `${dailyProgress.percentage}% attendance marking completed`}
                </p>
              </div>
            ) : (
              <div className="space-y-2">

                <div className="flex items-center justify-between gap-2">

                  <p className="text-2xl font-bold tabular-nums text-slate-400">
                    0 / 0
                  </p>

                  <CalendarOff
                    aria-hidden="true"
                    className="h-6 w-6 text-slate-400"
                  />
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {dayExclusion.excluded
                    ? dayExclusion.reason === "weekly_off"
                      ? "Weekly off day"
                      : "Confirmed holiday"
                    : "No classes available to mark"}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ======================================
          SYNC / OFFLINE NOTICE
      ====================================== */}

      {syncState === "offline" && (
        <Alert variant="warning">
          You are offline. Changes you make now are
          saved on this device and will sync
          automatically when you reconnect. Note:
          offline schedule changes cannot update
          server reminders until synced.
        </Alert>
      )}

      {/* ======================================
          MAIN AGENDA AND SUBJECT SUMMARY
      ====================================== */}

      <div className="grid gap-5 lg:grid-cols-3">

        <div className="lg:col-span-2 space-y-4">

          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4 dark:border-slate-800">

              <div>
                <CardTitle>
                  Schedule for{" "}
                  {formatReadableDate(selectedDate)}
                </CardTitle>

                <p className="text-xs text-slate-500 mt-0.5">
                  Attendance unlocks automatically
                  once a class ends.
                </p>
              </div>

              {endedEligibleOnDate.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void handleBulkAction("present")
                    }
                  >
                    <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                    Mark All Present
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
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

              {/* No timetable */}

              {weeklySlots.length === 0 &&
              dayOccurrences.length === 0 ? (
                <div className="py-8 text-center space-y-2.5">

                  <CalendarDays className="mx-auto h-9 w-9 text-slate-400" />

                  <p className="font-medium text-sm">
                    No timetable yet
                  </p>

                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Add your weekly classes manually
                    or import a timetable image to
                    populate your daily agenda.
                  </p>

                  <Link href="/timetable">
                    <Button
                      size="sm"
                      className="mt-1"
                    >
                      Set Up Timetable
                    </Button>
                  </Link>
                </div>
              ) : dayOccurrences.length === 0 &&
                dayExclusion.excluded ? (

                /* Weekly off or holiday */

                <div className="py-8 text-center space-y-2">

                  <CalendarOff className="mx-auto h-9 w-9 text-slate-400" />

                  <p className="font-medium text-sm">
                    {dayExclusion.reason === "weekly_off"
                      ? "Weekly Off Day"
                      : "Confirmed Holiday"}
                  </p>

                  <p className="text-xs text-slate-500">
                    Regular classes are excluded on
                    this date. You can still add an
                    Extra Class if one was held.
                  </p>
                </div>
              ) : dayOccurrences.length === 0 ? (

                /* No scheduled classes */

                <div className="py-8 text-center space-y-2">

                  <Clock className="mx-auto h-9 w-9 text-slate-400" />

                  <p className="font-medium text-sm">
                    No classes scheduled
                  </p>

                  <p className="text-xs text-slate-500">
                    Enjoy your free day or add an
                    Extra Class if needed.
                  </p>
                </div>
              ) : (
                <>

                  {endedEligibleOnDate.length > 0 &&
                    unmarkedEndedOnDate.length === 0 && (
                      <Alert variant="success">
                        All ended classes on{" "}
                        {formatReadableDate(selectedDate)}{" "}
                        have attendance marked.
                      </Alert>
                    )}

                  {/* Individual class cards */}

                  {dayOccurrences.map((occ) => {
                    const currentAtt =
                      attMap.get(occ.id) ?? "unmarked";

                    const lifecycle =
                      getOccurrenceLifecycle(
                        occ,
                        currentAtt,
                        now
                      );

                    const eligibility =
                      canMarkAttendance(occ, now);

                    return (
                      <div
                        key={occ.id}
                        className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800"
                      >

                        {/* Class information */}

                        <div className="flex items-start gap-3 min-w-0">

                          <div
                            className="mt-1 h-9 w-1.5 rounded-full shrink-0"
                            style={{
                              backgroundColor:
                                occ.color || "#4f46e5",
                            }}
                          />

                          <div className="min-w-0 space-y-1">

                            <div className="flex flex-wrap items-center gap-2">

                              <p className="font-semibold text-sm truncate">
                                {occ.subjectNameSnapshot}
                              </p>

                              <LifecycleBadge
                                lifecycle={lifecycle}
                              />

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
                                )}{" "}
                                –{" "}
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

                        {/* Attendance action buttons */}

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">

                          {occ.status === "scheduled" && (
                            <>

                              <Button
                                size="sm"
                                variant={
                                  currentAtt === "present"
                                    ? "success"
                                    : "outline"
                                }
                                disabled={!eligibility.allowed}
                                onClick={() =>
                                  void markAttendanceAction({
                                    occurrenceId: occ.id,
                                    status: "present",
                                    previousStatus: currentAtt,
                                  })
                                }
                              >
                                <Check className="h-3.5 w-3.5" />
                                Present
                              </Button>

                              <Button
                                size="sm"
                                variant={
                                  currentAtt === "absent"
                                    ? "danger"
                                    : "outline"
                                }
                                disabled={!eligibility.allowed}
                                onClick={() =>
                                  void markAttendanceAction({
                                    occurrenceId: occ.id,
                                    status: "absent",
                                    previousStatus: currentAtt,
                                  })
                                }
                              >
                                <X className="h-3.5 w-3.5" />
                                Absent
                              </Button>

                              {currentAtt !== "unmarked" && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  title="Return to Unmarked"
                                  aria-label="Return to Unmarked"
                                  onClick={() =>
                                    void markAttendanceAction({
                                      occurrenceId: occ.id,
                                      status: "unmarked",
                                      previousStatus: currentAtt,
                                    })
                                  }
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </Button>
                              )}

                              <Button
                                size="sm"
                                variant="ghost"
                                title="Cancel this class"
                                aria-label="Cancel this class"
                                onClick={() => {
                                  setCancelTarget(occ);
                                  setCancelReason("");
                                }}
                              >
                                <Ban className="h-3.5 w-3.5 text-slate-500" />
                              </Button>
                            </>
                          )}

                          {occ.status === "cancelled" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void cancelOrRestoreAction({
                                  occurrenceId: occ.id,
                                  action: "restore",
                                })
                              }
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Restore Class
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ====================================
            RIGHT SIDE: SUBJECT HEALTH
        ==================================== */}

        <div className="space-y-4">

          <Card>
            <CardHeader>
              <CardTitle>
                Subject Health
              </CardTitle>
            </CardHeader>

            <CardContent className="space-y-3">

              {!summary ||
              summary.subjects.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Subject attendance projections will
                  appear once classes are scheduled.
                </p>
              ) : (
                summary.subjects.map((subject) => (
                  <div
                    key={subject.subjectId}
                    className="rounded-lg border border-slate-100 p-3 dark:border-slate-800"
                  >

                    <div className="flex items-center justify-between gap-2">

                      <span className="font-medium text-sm truncate">
                        {subject.subjectName}
                      </span>

                      <span
                        className={`text-sm font-semibold ${
                          subject.projection.percentage === null
                            ? "text-slate-500"
                            : subject.projection.percentage >=
                              activeSemester.targetPercent
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {subject.projection.percentage !== null
                          ? `${subject.projection.percentage}%`
                          : "—"}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-500 mt-1">
                      {subject.projection.message}
                    </p>
                  </div>
                ))
              )}

              <Link
                href="/attendance"
                className="block pt-1"
              >
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                >
                  View Target Calculator
                </Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* ======================================
          ADD EXTRA CLASS MODAL
      ====================================== */}

      <AddExtraClassDialog
        open={extraOpen}
        onOpenChange={setExtraOpen}
        defaultDate={selectedDate}
      />

      {/* ======================================
          BULK OVERWRITE CONFIRMATION
      ====================================== */}

      <Dialog
        open={Boolean(bulkOverwriteConfirm)}
        onOpenChange={(open) => {
          if (!open) {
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
            {formatReadableDate(selectedDate)}{" "}
            already have attendance recorded (
            {bulkOverwriteConfirm?.alreadyMarkedCount}{" "}
            class
            {bulkOverwriteConfirm?.alreadyMarkedCount === 1
              ? ""
              : "es"}
            ). Do you want to overwrite them as{" "}
            <strong className="capitalize">
              {bulkOverwriteConfirm?.status}
            </strong>
            ?
          </DialogDescription>

          <div className="mt-4 flex justify-end gap-2">

            <Button
              variant="outline"
              onClick={() =>
                setBulkOverwriteConfirm(null)
              }
            >
              Cancel
            </Button>

            <Button
              variant="primary"
              onClick={async () => {
                if (!bulkOverwriteConfirm) return;

                await bulkMarkAttendanceAction({
                  classDate: selectedDate,
                  status: bulkOverwriteConfirm.status,
                  overwriteExisting: true,
                });

                setBulkOverwriteConfirm(null);
              }}
            >
              Confirm Overwrite
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ======================================
          CANCEL CLASS DIALOG
      ====================================== */}

      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setCancelTarget(null);
          }
        }}
      >
        <DialogContent>

          <DialogTitle>
            Cancel Class
          </DialogTitle>

          <DialogDescription>
            Cancel {cancelTarget?.subjectNameSnapshot}{" "}
            on {cancelTarget?.classDate}? Cancelled
            classes are excluded from attendance totals
            and can be restored anytime.
          </DialogDescription>

          <div className="mt-3 space-y-3">

            <Input
              value={cancelReason}
              onChange={(event) =>
                setCancelReason(event.target.value)
              }
              placeholder="Optional reason (e.g. Faculty unavailable)"
            />

            <div className="flex justify-end gap-2">

              <Button
                variant="outline"
                onClick={() =>
                  setCancelTarget(null)
                }
              >
                Keep Class
              </Button>

              <Button
                variant="danger"
                onClick={async () => {
                  if (!cancelTarget) return;

                  await cancelOrRestoreAction({
                    occurrenceId: cancelTarget.id,
                    action: "cancel",
                    reason:
                      cancelReason.trim() || undefined,
                  });

                  setCancelTarget(null);
                }}
              >
                <AlertTriangle className="h-4 w-4" />
                Cancel Class
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}