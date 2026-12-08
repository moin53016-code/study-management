"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CalendarOff,
  ChartNoAxesCombined,
  CheckCheck,
  Clock,
  MapPin,
  RefreshCw,
} from "lucide-react";

import { useAppData } from "@/components/providers/AppDataProvider";

import {
  Alert,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  LifecycleBadge,
} from "@/components/ui/primitives";

import {
  computeAttendanceSummary,
  getOccurrenceLifecycle,
} from "@/features/attendance/calculations";

import {
  isDateExcludedByOffOrHoliday,
} from "@/features/timetable/schedule-engine";

import {
  formatReadableDate,
  formatTimeDisplay,
  getTodayDateString,
} from "@/lib/dates/timezone";

export default function TodayPage() {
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

  // Dashboard always shows the active semester.
  // Do not accidentally display an archived semester
  // after returning from History or Reports.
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

  const timeFmt = profile?.timeFormat ?? "12h";

  const semesterOccurrences = React.useMemo(
    () =>
      occurrences.filter(
        (occ) =>
          occ.semesterId === activeSemesterId &&
          !occ.deletedAt
      ),
    [occurrences, activeSemesterId]
  );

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
      semesterOccurrences,
      attendanceRecords,
      activeSemester.targetPercent,
      now
    );
  }, [
    activeSemester,
    semesterOccurrences,
    attendanceRecords,
    now,
  ]);

  const dayOccurrences = React.useMemo(
    () =>
      semesterOccurrences
        .filter((occ) => occ.classDate === todayStr)
        .sort((a, b) =>
          a.startTime.localeCompare(b.startTime)
        ),
    [semesterOccurrences, todayStr]
  );

  const nextUpcomingToday = React.useMemo(
    () =>
      dayOccurrences
        .filter(
          (occ) =>
            occ.status === "scheduled" &&
            new Date(occ.endsAtUtc).getTime() >
              now.getTime()
        )
        .sort((a, b) =>
          a.startsAtUtc.localeCompare(b.startsAtUtc)
        )[0],
    [dayOccurrences, now]
  );

  const dayExclusion = activeSemester
    ? isDateExcludedByOffOrHoliday(
        todayStr,
        activeSemester.weeklyOffDays,
        holidays
      )
    : {
        excluded: false,
        reason: null,
      };

  const dailyProgress = React.useMemo(() => {
    const eligible = dayOccurrences.filter(
      (occ) => occ.status === "scheduled"
    );

    const total = eligible.length;

    const marked = eligible.filter((occ) => {
      const status = attMap.get(occ.id);
      return status === "present" || status === "absent";
    }).length;

    return {
      total,
      marked,
      percentage:
        total > 0
          ? Math.round((marked / total) * 100)
          : 0,
      completed: total > 0 && marked === total,
    };
  }, [dayOccurrences, attMap]);

  if (!activeSemester) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-semibold tracking-tight">
          Today
        </h1>

        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <CalendarDays className="mx-auto h-10 w-10 text-indigo-600" />

            <h2 className="text-lg font-semibold">
              No active semester
            </h2>

            <p className="text-sm text-slate-500">
              Start a semester to track classes and attendance.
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
      {/* Read-only dashboard heading */}

      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
          {activeSemester.name}
        </p>

        <h1 className="text-2xl font-semibold tracking-tight">
          Today · {formatReadableDate(todayStr)}
        </h1>
      </div>

      {/* Dashboard metrics */}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Overall Attendance */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium uppercase tracking-wider">
              Overall Attendance
            </CardTitle>
          </CardHeader>

          <CardContent>
            {summary && summary.projection.percentage !== null ? (
              <>
                <p className="text-2xl font-bold">
                  {summary.projection.percentage}%
                </p>

                <p className="mt-1 text-xs text-slate-500">
                  {summary.present} Present ·{" "}
                  {summary.absent} Absent (Target{" "}
                  {activeSemester.targetPercent}%)
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold">
                  No attendance recorded
                </p>

                <p className="mt-1 text-xs text-slate-500">
                  Target: {activeSemester.targetPercent}%
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {/* Ended and Unmarked */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium uppercase tracking-wider">
              Ended &amp; Unmarked
            </CardTitle>
          </CardHeader>

          <CardContent>
            <p className="text-2xl font-bold text-amber-600 dark:text-amber-400">
              {summary?.unmarkedEnded ?? 0}
            </p>

            <p className="mt-1 text-xs text-slate-500">
              {summary && summary.unmarkedEnded > 0
                ? "Ended classes awaiting your mark"
                : "All ended classes are marked"}
            </p>
          </CardContent>
        </Card>

        {/* Next Class Today */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium uppercase tracking-wider">
              Next Class Today
            </CardTitle>
          </CardHeader>

          <CardContent>
            {nextUpcomingToday ? (
              <>
                <p className="truncate text-base font-semibold">
                  {nextUpcomingToday.subjectNameSnapshot}
                </p>

                <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                  <Clock className="h-3.5 w-3.5 shrink-0" />

                  {formatTimeDisplay(
                    nextUpcomingToday.startTime,
                    timeFmt
                  )}

                  {nextUpcomingToday.room
                    ? ` · ${nextUpcomingToday.room}`
                    : ""}
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold">
                  No upcoming classes
                </p>

                <p className="mt-1 text-xs text-slate-500">
                  Rest of today is clear
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {/* Minimal Today's Progress */}

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium uppercase tracking-wider">
              Today&apos;s Progress
            </CardTitle>
          </CardHeader>

          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`text-2xl font-bold tabular-nums ${
                    dailyProgress.completed
                      ? "text-emerald-600 dark:text-emerald-400"
                      : dailyProgress.total === 0
                      ? "text-slate-400"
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
                <CheckCheck className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
              ) : dailyProgress.total === 0 ? (
                <CalendarOff className="h-6 w-6 text-slate-400" />
              ) : (
                <ChartNoAxesCombined className="h-6 w-6 text-indigo-500 dark:text-indigo-400" />
              )}
            </div>

            <div
              role="progressbar"
              aria-label="Today's attendance marking progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={dailyProgress.percentage}
              aria-valuetext={`${dailyProgress.marked} of ${dailyProgress.total} classes marked`}
              className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
            >
              <div
                className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${
                  dailyProgress.completed
                    ? "bg-emerald-500"
                    : "bg-indigo-500 dark:bg-indigo-400"
                }`}
                style={{
                  width: `${dailyProgress.percentage}%`,
                }}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {syncState === "offline" && (
        <Alert variant="warning">
          You are offline. Showing locally available academic records.
        </Alert>
      )}

      {/* Read-only schedule and subject health */}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <CardTitle>Today&apos;s Schedule</CardTitle>

                <p className="mt-0.5 text-xs text-slate-500">
                  {formatReadableDate(todayStr)}
                </p>
              </div>

              <Link
                href="/schedule"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Manage Schedule
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardHeader>

            <CardContent className="pt-4 space-y-3">
              {dayOccurrences.length === 0 ? (
                <div className="py-7 text-center space-y-2">
                  {dayExclusion.excluded ? (
                    <>
                      <CalendarOff className="mx-auto h-9 w-9 text-slate-400" />

                      <p className="text-sm font-medium">
                        {dayExclusion.reason === "weekly_off"
                          ? "Weekly Off Day"
                          : "Confirmed Holiday"}
                      </p>
                    </>
                  ) : weeklySlots.length === 0 ? (
                    <>
                      <CalendarDays className="mx-auto h-9 w-9 text-slate-400" />

                      <p className="text-sm font-medium">
                        No timetable yet
                      </p>

                      <Link
                        href="/timetable"
                        className="inline-flex text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        Set Up Timetable
                      </Link>
                    </>
                  ) : (
                    <>
                      <Clock className="mx-auto h-9 w-9 text-slate-400" />

                      <p className="text-sm font-medium">
                        No classes scheduled today
                      </p>
                    </>
                  )}
                </div>
              ) : (
                dayOccurrences.map((occ) => {
                  const currentAtt =
                    attMap.get(occ.id) ?? "unmarked";

                  const lifecycle = getOccurrenceLifecycle(
                    occ,
                    currentAtt,
                    now
                  );

                  return (
                    <div
                      key={occ.id}
                      className="flex items-start gap-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800"
                    >
                      <div
                        className="mt-1 h-9 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: occ.color || "#4f46e5",
                        }}
                      />

                      <div className="min-w-0 flex-1 space-y-1">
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

                            {formatTimeDisplay(occ.startTime, timeFmt)}
                            {" – "}
                            {formatTimeDisplay(occ.endTime, timeFmt)}
                          </span>

                          {occ.room && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" />
                              {occ.room}
                            </span>
                          )}
                        </div>

                        {occ.status === "cancelled" &&
                          occ.cancelReason && (
                            <p className="text-[11px] text-slate-500">
                              Reason: {occ.cancelReason}
                            </p>
                          )}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>

        {/* Subject Health */}

        <div>
          <Card>
            <CardHeader>
              <CardTitle>Subject Health</CardTitle>
            </CardHeader>

            <CardContent className="space-y-3">
              {!summary || summary.subjects.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Subject attendance projections will appear once
                  classes are scheduled.
                </p>
              ) : (
                summary.subjects.map((subject) => (
                  <div
                    key={subject.subjectId}
                    className="rounded-lg border border-slate-100 p-3 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">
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

                    <p className="mt-1 text-[11px] text-slate-500">
                      {subject.projection.message}
                    </p>
                  </div>
                ))
              )}

              <Link
                href="/attendance"
                className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                View Target Calculator
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}