"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Info, Target } from "lucide-react";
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
import { computeAttendanceSummary } from "@/features/attendance/calculations";

export default function AttendancePage() {
  const { activeSemester, occurrences, attendanceRecords } = useAppData();
  const semesterId = activeSemester?.id ?? null;
  const defaultTarget = activeSemester?.targetPercent ?? 75;
  const [targetSource, setTargetSource] = React.useState({ semesterId, defaultTarget });
  const [targetInput, setTargetInput] = React.useState(defaultTarget);

  // Reset only when the semester or its saved target actually changes.
  // A background snapshot refresh must not overwrite the user's draft.
  if (targetSource.semesterId !== semesterId || targetSource.defaultTarget !== defaultTarget) {
    setTargetSource({ semesterId, defaultTarget });
    setTargetInput(defaultTarget);
  }

  const safeTarget = Math.min(100, Math.max(1, Math.round(targetInput || 75)));

  const summary = React.useMemo(() => {
    return computeAttendanceSummary(
      occurrences,
      attendanceRecords,
      safeTarget,
      new Date()
    );
  }, [occurrences, attendanceRecords, safeTarget]);

  if (!activeSemester) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Attendance</h1>
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <p className="font-medium">No active semester</p>
            <Link href="/semesters">
              <Button size="sm">Manage Semesters</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Attendance &amp; Targets
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {activeSemester.name} · Overall percentage uses total Present /
            (Present + Absent) across eligible classes.
          </p>
        </div>

        <div className="w-full sm:w-48">
          <FieldLabel htmlFor="target-pct">Target percentage (%)</FieldLabel>
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-indigo-600 shrink-0" />
            <Input
              id="target-pct"
              type="number"
              min={1}
              max={100}
              value={targetInput}
              onChange={(e) => setTargetInput(Number(e.target.value))}
            />
          </div>
        </div>
      </div>

      {summary.unmarkedEnded > 0 && (
        <Alert variant="warning" title="Unmarked Ended Classes">
          You have <strong>{summary.unmarkedEnded}</strong> ended class
          {summary.unmarkedEnded === 1 ? "" : "es"} still marked as Unmarked.
          Unmarked classes are excluded from percentages and never converted to
          Absent automatically—projections below are estimates until marked.{" "}
          <Link href="/history?unmarked=1" className="underline font-medium">
            Review unmarked classes
          </Link>
        </Alert>
      )}

      {/* Overall Summary Card */}
      <Card>
        <CardHeader>
          <CardTitle>Overall Attendance</CardTitle>
          <CardDescription>
            Excludes cancelled classes ({summary.cancelled}), holiday-excluded
            classes ({summary.holidayExcluded}), and upcoming classes (
            {summary.upcoming}).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {summary.projection.hasRecords ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-baseline gap-3">
                <span
                  className={`text-4xl font-bold ${
                    (summary.projection.percentage ?? 0) >= safeTarget
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {summary.projection.percentage}%
                </span>
                <span className="text-sm text-slate-500">
                  ({summary.present} Present / {summary.totalMarked} Marked)
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-xs">
                <span className="rounded-md bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  Present: {summary.present}
                </span>
                <span className="rounded-md bg-red-50 px-2.5 py-1 font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                  Absent: {summary.absent}
                </span>
                <span className="rounded-md bg-amber-50 px-2.5 py-1 font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  Unmarked: {summary.unmarkedEnded}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300">
              <Info className="h-4 w-4 text-indigo-600" />
              <span>{summary.projection.message}</span>
            </div>
          )}

          {summary.projection.hasRecords && (
            <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/60 flex items-start gap-2.5">
              {summary.projection.status === "met" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
              )}
              <p>{summary.projection.message}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Per-Subject Breakdown */}
      <div className="grid gap-4 md:grid-cols-2">
        {summary.subjects.length === 0 ? (
          <Card className="md:col-span-2">
            <CardContent className="py-8 text-center text-sm text-slate-500">
              No classes scheduled yet for this semester.
            </CardContent>
          </Card>
        ) : (
          summary.subjects.map((sub) => (
            <Card key={sub.subjectId}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: sub.color }}
                    />
                    <CardTitle className="truncate">{sub.subjectName}</CardTitle>
                  </div>
                  <span
                    className={`text-lg font-bold ${
                      sub.projection.percentage === null
                        ? "text-slate-500 text-sm font-medium"
                        : sub.projection.percentage >= safeTarget
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {sub.projection.percentage !== null
                      ? `${sub.projection.percentage}%`
                      : "No attendance recorded"}
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span>Present: {sub.present}</span>
                  <span>· Absent: {sub.absent}</span>
                  <span>· Unmarked: {sub.unmarkedEnded}</span>
                  {sub.cancelled > 0 && <span>· Cancelled: {sub.cancelled}</span>}
                  {sub.extraCount > 0 && <span>· Extra: {sub.extraCount}</span>}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 rounded-md bg-slate-50 p-2.5 dark:bg-slate-800/50">
                  {sub.projection.message}
                </p>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
