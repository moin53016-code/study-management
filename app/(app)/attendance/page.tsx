"use client";

import * as React from "react";
import Link from "next/link";

import {
  useAppData,
} from "@/components/providers/AppDataProvider";

import {
  Alert,
  Card,
  CardContent,
} from "@/components/ui/primitives";

import {
  AttendanceAnalytics,
  AttendanceTargetEditor,
  SemesterDataNotice,
  SubjectHealthCard,
  useAnalyticsClock,
  useAttendanceTargetDraft,
} from "@/components/domain/AttendanceAnalytics";

import {
  computeAttendanceSummary,
} from "@/features/attendance/calculations";

import {
  buildFutureLectures,
} from "@/features/attendance/analytics";

export default function AttendancePage() {
  const {
    activeSemester,
    selectedSemester,
    selectSemesterId,
    semesterDataReady,
    occurrences,
    attendanceRecords,
    timetableVersions,
    weeklySlots,
    holidays,
    syncState,
  } = useAppData();

  const draft = useAttendanceTargetDraft();

  const now = useAnalyticsClock();

  const id = activeSemester?.id;

  const eligible = React.useMemo(
    () =>
      occurrences.filter(
        (o) =>
          o.semesterId === id &&
          !o.deletedAt
      ),
    [occurrences, id]
  );

  const records = React.useMemo(
    () =>
      attendanceRecords.filter(
        (r) => r.semesterId === id
      ),
    [attendanceRecords, id]
  );

  const summary = React.useMemo(
    () =>
      activeSemester
        ? computeAttendanceSummary(
            eligible,
            records,
            draft.preview,
            now
          )
        : null,
    [
      activeSemester,
      eligible,
      records,
      draft.preview,
      now,
    ]
  );

  const future = React.useMemo(
    () =>
      activeSemester && semesterDataReady
        ? buildFutureLectures({
            semester: activeSemester,
            versions: timetableVersions,
            slots: weeklySlots,
            holidays,
            occurrences: eligible,
            attendanceRecords: records,
            now,
          })
        : [],
    [
      activeSemester,
      semesterDataReady,
      timetableVersions,
      weeklySlots,
      holidays,
      eligible,
      records,
      now,
    ]
  );

  // No active semester

  if (!activeSemester || !summary) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">
          Attendance &amp; Analytics
        </h1>

        <Card>
          <CardContent className="space-y-3 py-10 text-center">
            <p className="font-medium">
              No active semester
            </p>

            <Link
              href="/semesters"
              className="inline-flex rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white"
            >
              Manage Semesters
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Prevent archived semester records from
  // appearing in active semester analytics.

  if (
    selectedSemester?.id !== id ||
    !semesterDataReady
  ) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">
          Attendance &amp; Analytics
        </h1>

        <SemesterDataNotice />
      </div>
    );
  }

  return (
    <div className="space-y-5">

      {/* Page Header */}

      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
          {activeSemester.name} · Active Semester
        </p>

        <h1 className="text-2xl font-semibold tracking-tight">
          Attendance &amp; Analytics
        </h1>

        <p className="mt-1 text-sm text-slate-500">
          Overall attendance uses Present /
          (Present + Absent), not the average
          of subject percentages.
        </p>
      </div>

      {/* Offline Status */}

      {syncState === "offline" && (
        <Alert variant="warning">
          Offline: analytics use the locally
          saved attendance and timetable.
        </Alert>
      )}

      {/* Global Attendance Target */}

      <AttendanceTargetEditor
        draft={draft}
        allowPreview
      />

      {/* Incomplete Attendance Warning */}

      {summary.unmarkedEnded > 0 && (
        <Alert
          variant="warning"
          title="Attendance estimates are incomplete"
        >
          {summary.unmarkedEnded} ended classes
          are still unmarked and are excluded
          from projections.{" "}

          <Link
            href="/history?unmarked=1"
            onClick={() =>
              selectSemesterId(activeSemester.id)
            }
            className="font-medium underline"
          >
            Review unmarked classes
          </Link>
        </Alert>
      )}

      {/* Detailed Attendance Analytics */}

      <AttendanceAnalytics
        summary={summary}
        target={draft.preview}
        futureLectures={future}
        detailed
      />

      {/* Detailed Subject Health */}

      <SubjectHealthCard
        subjects={summary.subjects}
        target={draft.preview}
        futureLectures={future}
        detailed
      />

    </div>
  );
}