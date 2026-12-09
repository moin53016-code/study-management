"use client";

import * as React from "react";
import Link from "next/link";

import {
  ChartNoAxesCombined,
  Target,
  RefreshCw,
} from "lucide-react";

import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FieldLabel,
  Input,
} from "@/components/ui/primitives";

import {
  useAppData,
} from "@/components/providers/AppDataProvider";

import type {
  OverallAttendanceSummary,
  SubjectAttendanceStats,
} from "@/features/attendance/calculations";

import {
  estimateRecovery,
  getRecoveryMilestones,
  projectedAttendance,
  RECOVERY_HORIZON_DAYS,
  type AttendanceProgressPoint,
  type FutureLecture,
  type WeeklyAttendanceDay,
} from "@/features/attendance/analytics";

import {
  formatReadableDate,
} from "@/lib/dates/timezone";

export function useAnalyticsClock() {
  const [now, setNow] = React.useState(
    () => new Date()
  );

  React.useEffect(() => {
    const timer = window.setInterval(
      () => setNow(new Date()),
      30000
    );

    return () => window.clearInterval(timer);
  }, []);

  return now;
}

export function useAttendanceTargetDraft() {
  const {
    activeSemester,
    profile,
  } = useAppData();

  const saved =
    activeSemester?.targetPercent ??
    profile?.defaultTargetPercent ??
    75;

  const source =
    `${activeSemester?.id ?? "default"}:` +
    `${saved}:` +
    `${profile?.defaultTargetPercent ?? ""}`;

  const [state, setState] = React.useState({
    source,
    value: String(saved),
  });

  const value =
    state.source === source
      ? state.value
      : String(saved);

  if (state.source !== source) {
    setState({
      source,
      value: String(saved),
    });
  }

  const setValue = (next: string) =>
    setState({
      source,
      value: next,
    });

  const parsed = Number(value);

  const valid =
    value.trim() !== "" &&
    Number.isInteger(parsed) &&
    parsed >= 1 &&
    parsed <= 100;

  return {
    value,
    setValue,
    saved,
    valid,
    preview: valid ? parsed : saved,
  };
}

export function AttendanceTargetEditor({
  draft,
  allowPreview = false,
}: {
  draft: ReturnType<
    typeof useAttendanceTargetDraft
  >;
  allowPreview?: boolean;
}) {
  const {
    activeSemester,
    profile,
    isOnline,
    saveAttendanceTarget,
    syncNow,
  } = useAppData();

  const [busy, setBusy] =
    React.useState(false);

  const [notice, setNotice] =
    React.useState<{
      kind: "success" | "warning" | "error";
      text: string;
    } | null>(null);

  const id = React.useId();

  const lock = React.useRef(false);

  const mismatch =
    activeSemester &&
    profile &&
    activeSemester.targetPercent !==
      profile.defaultTargetPercent;

  const unsaved =
    draft.valid &&
    draft.preview !== draft.saved;

  async function save(
    event: React.FormEvent
  ) {
    event.preventDefault();

    if (
      !draft.valid ||
      !isOnline ||
      lock.current
    ) {
      return;
    }

    lock.current = true;

    setBusy(true);
    setNotice(null);

    try {
      const result =
        await saveAttendanceTarget(
          draft.preview
        );

      setNotice(
        result.synced
          ? {
              kind: "success",
              text:
                `Attendance target saved at ` +
                `${draft.preview}%.`,
            }
          : {
              kind: "warning",
              text:
                "Target saved on the server. " +
                "Local sync is pending; retry sync " +
                "to refresh all pages.",
            }
      );
    } catch (error) {
      setNotice({
        kind: "error",

        text:
          error instanceof Error
            ? error.message
            : "Failed to save target.",
      });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Target className="h-5 w-5 text-indigo-500" />
          Attendance Target
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-3">
        <form
          onSubmit={save}
          className="space-y-3"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="w-full sm:max-w-48">
              <FieldLabel htmlFor={id}>
                Attendance target (%)
              </FieldLabel>

              <Input
                id={id}
                type="number"
                min={1}
                max={100}
                step={1}
                required
                value={draft.value}
                disabled={busy}
                onChange={(e) => {
                  draft.setValue(
                    e.target.value
                  );
                  setNotice(null);
                }}
              />
            </div>

            <Button
              type="submit"
              disabled={
                !isOnline ||
                busy ||
                !draft.valid
              }
            >
              {busy
                ? "Saving…"
                : "Save Attendance Target"}
            </Button>
          </div>

          <p className="text-xs text-slate-500">
            Saved: {draft.saved}% · Applies to
            the active semester and the default
            for new semesters. Archived targets
            stay unchanged.
          </p>

          {mismatch && (
            <Alert variant="warning">
              Your old profile default (
              {profile.defaultTargetPercent}%)
              differs from the active target (
              {activeSemester.targetPercent}%).
              Save your preferred value once to
              synchronize both.
            </Alert>
          )}

          {!draft.valid && (
            <p className="text-xs text-red-600 dark:text-red-400">
              Enter a whole number from 1 to 100.
            </p>
          )}

          {allowPreview && unsaved && (
            <p className="text-xs text-indigo-600 dark:text-indigo-400">
              Previewing {draft.preview}% —
              save to apply this target everywhere.
            </p>
          )}

          {!isOnline && (
            <p className="text-xs text-slate-500">
              You can preview targets offline.
              Saving requires internet.
            </p>
          )}
        </form>

        {notice && (
          <Alert variant={notice.kind}>
            {notice.text}

            {notice.kind === "warning" && (
              <Button
                className="ml-2"
                size="sm"
                variant="outline"
                onClick={() =>
                  void syncNow({ fresh: true })
                }
              >
                Retry sync
              </Button>
            )}
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

export function SemesterDataNotice() {
  const {
    isOnline,
    syncState,
    syncError,
    syncNow,
  } = useAppData();

  return (
    <Card>
      <CardContent className="space-y-3 py-6 text-center">
        <RefreshCw
          className={`mx-auto h-6 w-6 text-indigo-500 ${
            syncState === "syncing"
              ? "animate-spin"
              : ""
          }`}
        />

        <p className="text-sm font-medium">
          {!isOnline
            ? "Semester data is not available on this device yet"
            : "Loading semester records"}
        </p>

        <p className="text-xs text-slate-500">
          {syncError ??
            "Attendance will appear after the correct semester snapshot is downloaded."}
        </p>

        {isOnline && (
          <Button
            variant="outline"
            size="sm"
            disabled={syncState === "syncing"}
            onClick={() =>
              void syncNow({ fresh: true })
            }
          >
            Retry sync
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function WeeklyAttendanceCard({
  percentage,
  days,
  present,
  total,
}: {
  percentage: number | null;
  days: WeeklyAttendanceDay[];
  present: number;
  total: number;
}) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-xs font-medium uppercase tracking-wider">
          Weekly Attendance
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-1">
          <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
            {percentage === null
              ? "—"
              : `${percentage}%`}
          </p>

          <p className="text-[11px] text-slate-500">
            {present}/{total} classes
          </p>
        </div>

        <div
          className="grid grid-cols-6 gap-1"
          aria-label="Monday to Saturday attendance"
        >
          {days.map((day) => (
            <div
              key={day.date}
              className="min-w-0 text-center"
              title={`${day.label}: ${
                day.percentage === null
                  ? "No marked classes"
                  : `${day.percentage}% (${day.present}/${day.total})`
              }`}
            >
              <div className="flex h-9 items-end justify-center">
                <div
                  className={`w-full max-w-6 rounded-sm ${
                    day.percentage === null
                      ? "bg-slate-200 dark:bg-slate-700"
                      : day.percentage === 0
                      ? "bg-red-500"
                      : "bg-indigo-500 dark:bg-indigo-400"
                  }`}
                  style={{
                    height:
                      day.percentage === null
                        ? "2px"
                        : `${Math.max(
                            7,
                            day.percentage
                          )}%`,
                  }}
                />
              </div>

              <p className="mt-1 text-[9px] text-slate-500 sm:text-[10px]">
                {day.label}
              </p>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function Metric({
  label,
  value,
  detail,
  color = "",
}: {
  label: string;
  value: string | number;
  detail?: string;
  color?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {label}
      </p>

      <p
        className={`mt-1 break-words text-xl font-bold tabular-nums ${color}`}
      >
        {value}
      </p>

      {detail && (
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          {detail}
        </p>
      )}
    </div>
  );
}

function RecoveryGraph({
  present,
  absent,
  target,
  required,
}: {
  present: number;
  absent: number;
  target: number;
  required: number | null;
}) {
  const width = 600;
  const left = 40;
  const right = 20;
  const top = 15;
  const bottom = 150;

  const max = Math.max(
    20,
    required && required > 0
      ? Math.ceil(required * 1.12)
      : 100
  );

  const x = (n: number) =>
    left +
    (n / max) *
      (width - left - right);

  const y = (n: number) =>
    bottom -
    (n / 100) *
      (bottom - top);

  const points = Array.from(
    { length: 61 },
    (_, i) => {
      const n = Math.round(
        (max * i) / 60
      );

      return `${x(n)},${y(
        projectedAttendance(
          present,
          absent,
          n
        ) ?? 0
      )}`;
    }
  ).join(" ");

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">
        Attendance Recovery Projection
      </p>

      <svg
        viewBox="0 0 600 180"
        className="w-full text-slate-500 dark:text-slate-400"
        role="img"
        aria-label={`Projected attendance assuming all future lectures are present, target ${target}%`}
      >
        {[0, 25, 50, 75, 100].map((n) => (
          <g key={n}>
            <line
              x1={left}
              x2={width - right}
              y1={y(n)}
              y2={y(n)}
              stroke="currentColor"
              strokeOpacity="0.2"
              strokeDasharray="4 4"
            />

            <text
              x={left - 6}
              y={y(n) + 4}
              textAnchor="end"
              fill="currentColor"
              fontSize="12"
            >
              {n}%
            </text>
          </g>
        ))}

        <polygon
          points={`${left},${bottom} ${points} ${width - right},${bottom}`}
          fill="#818cf8"
          opacity="0.08"
        />

        <polyline
          points={points}
          fill="none"
          stroke="#818cf8"
          strokeWidth="3"
          strokeLinejoin="round"
        />

        <line
          x1={left}
          x2={width - right}
          y1={y(target)}
          y2={y(target)}
          stroke="#10b981"
          strokeDasharray="6 4"
          strokeWidth="1.5"
        />

        {required !== null &&
          required > 0 && (
            <circle
              cx={x(required)}
              cy={y(
                projectedAttendance(
                  present,
                  absent,
                  required
                ) ?? target
              )}
              r="5"
              fill="#10b981"
            />
          )}

        {Array.from(
          { length: 5 },
          (_, i) => {
            const n = Math.round(
              (max * i) / 4
            );

            return (
              <text
                key={i}
                x={x(n)}
                y="170"
                fontSize="12"
                textAnchor="middle"
                fill="currentColor"
              >
                {n}
              </text>
            );
          }
        )}
      </svg>

      <div className="flex flex-wrap justify-center gap-4 text-[11px] text-slate-500">
        <span>
          <span className="mr-1 inline-block h-2 w-2 rounded-full bg-indigo-400" />
          Projected attendance
        </span>

        <span>
          <span className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />
          Target {target}%
        </span>
      </div>

      <p className="text-center text-[11px] text-slate-500">
        Future consecutive attended lectures
      </p>
    </div>
  );
}

function AttendanceProgressGraph({ points, target }: { points: AttendanceProgressPoint[]; target: number }) {
  const left = 42, right = 576, top = 20, bottom = 155;
  const y = (value: number) => bottom - (value / 100) * (bottom - top);
  const first = points[0];
  const last = points[points.length - 1];
  const dayTime = (date: string) => Date.parse(date + "T00:00:00Z");
  const span = first && last ? dayTime(last.date) - dayTime(first.date) : 0;
  const x = (date: string) => span && first ? left + (dayTime(date) - dayTime(first.date)) / span * (right - left) : (left + right) / 2;
  const line = points.map(point => x(point.date) + "," + y(point.percentage)).join(" ");
  const tickIndexes = [...new Set(Array.from({ length: Math.min(5, points.length) }, (_, i) => Math.round(i * (points.length - 1) / Math.max(1, Math.min(5, points.length) - 1))))];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">Attendance Progress</p>
          <p className="mt-1 text-xs text-slate-500">Actual cumulative attendance over time</p>
        </div>
        <span className="text-lg font-semibold text-indigo-600 dark:text-indigo-400">{last ? last.percentage.toFixed(1) + "%" : "—"}</span>
      </div>
      {!last ? <p className="rounded-lg border border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-slate-800">Mark attendance to see your progress.</p> : (
        <svg viewBox="0 0 600 190" className="w-full text-slate-500 dark:text-slate-400" role="img" aria-label={`Actual attendance progress, current ${last.percentage.toFixed(1)}%, target ${target}%`}>
          {[0, 25, 50, 75, 100].map(n => (
            <g key={n}>
              <line x1={left} x2={right} y1={y(n)} y2={y(n)} stroke="currentColor" strokeOpacity="0.2" strokeDasharray="4 4" />
              <text x={left - 6} y={y(n) + 4} textAnchor="end" fontSize="12" fill="currentColor">{n}%</text>
            </g>
          ))}
          {points.length > 1 && <polygon points={`${x(first.date)},${bottom} ${line} ${x(last.date)},${bottom}`} fill="#818cf8" opacity="0.10" />}
          <line x1={left} x2={right} y1={y(target)} y2={y(target)} stroke="#10b981" strokeWidth="1.5" strokeDasharray="6 4" />
          <polyline points={line} fill="none" stroke="#818cf8" strokeWidth="3" strokeLinejoin="round" />
          {points.map((point, i) => <circle key={point.date} cx={x(point.date)} cy={y(point.percentage)} r={i === points.length - 1 ? 4.5 : 2} fill="#818cf8"><title>{point.date}: {point.percentage.toFixed(1)}% ({point.present}/{point.present + point.absent})</title></circle>)}
          {tickIndexes.map(i => <text key={points[i].date} x={x(points[i].date)} y="176" textAnchor={i === 0 && points.length > 1 ? "start" : i === points.length - 1 && points.length > 1 ? "end" : "middle"} fontSize="11" fill="currentColor">{new Date(points[i].date + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</text>)}
        </svg>
      )}
      <div className="flex flex-wrap justify-center gap-4 text-[11px] text-slate-500">
        <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-indigo-400" />Actual attendance</span>
        <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />Target {target}%</span>
      </div>
    </div>
  );
}

export function AttendanceAnalytics({
  summary,
  target,
  futureLectures,
  detailed = false,
  progressPoints,
}: {
  summary: OverallAttendanceSummary;
  target: number;
  futureLectures: FutureLecture[];
  detailed?: boolean;
  progressPoints?: AttendanceProgressPoint[];
}) {
  const projection = summary.projection;

  const recovery = estimateRecovery(
    projection.requiredFutureClasses,
    futureLectures
  );

  const current = summary.totalMarked
    ? (100 * summary.present) /
      summary.totalMarked
    : null;

  const milestones = detailed
    ? getRecoveryMilestones(
        summary.present,
        summary.absent,
        target,
        futureLectures
      )
    : [];

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <ChartNoAxesCombined className="h-5 w-5 text-indigo-500" />
            Attendance Analytics
          </CardTitle>

          {!detailed && (
            <Link
              href="/attendance"
              className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              View Full Analytics
            </Link>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <Metric
            label="Current Attendance"
            value={
              current === null
                ? "—"
                : `${current.toFixed(1)}%`
            }
            detail={`${summary.present} / ${summary.totalMarked} Classes`}
            color={
              projection.status === "met"
                ? "text-emerald-600 dark:text-emerald-400"
                : current === null
                ? ""
                : "text-red-600 dark:text-red-400"
            }
          />

          <Metric
            label="Target Attendance"
            value={`${target}%`}
            detail={
              current === null
                ? undefined
                : `${Math.max(
                    0,
                    target - current
                  ).toFixed(1)} percentage points gap`
            }
          />

          <Metric
            label={
              projection.status === "met"
                ? "Safe to Miss"
                : "Lectures Required"
            }
            value={
              projection.status === "met"
                ? projection.allowedMissedClasses ?? 0
                : recovery.requiredLectures ?? "—"
            }
            detail={
              projection.status === "met"
                ? "Overall target only"
                : "Consecutive Present"
            }
            color="text-amber-600 dark:text-amber-400"
          />

          <Metric
            label="Estimated College Days"
            value={
              recovery.collegeDays ?? "—"
            }
            detail={
              recovery.estimatedDate
                ? formatReadableDate(
                    recovery.estimatedDate
                  )
                : recovery.collegeDays === 0
                ? "Target achieved"
                : "No estimate available"
            }
            color="text-indigo-600 dark:text-indigo-400"
          />
        </div>

        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <p className="text-sm font-semibold">
            {projection.status === "met"
              ? "Target Achieved"
              : "Your Recovery Plan"}
          </p>

          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {projection.message}
          </p>

          {recovery.estimatedDate && (
            <p className="mt-1 text-xs">
              Estimated target date:{" "}
              <strong>
                {formatReadableDate(
                  recovery.estimatedDate
                )}
              </strong>
            </p>
          )}

          {recovery.requiredLectures !== null &&
            recovery.requiredLectures > 0 &&
            recovery.estimatedDate === null && (
              <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                Only {futureLectures.length} future
                lectures are available in the{" "}
                {RECOVERY_HORIZON_DAYS}-day
                forecast. No recovery date can be
                estimated.
              </p>
            )}
        </div>

        {progressPoints !== undefined ? (
          <AttendanceProgressGraph points={progressPoints} target={target} />
        ) : projection.hasRecords && (
          <RecoveryGraph
            present={summary.present}
            absent={summary.absent}
            target={target}
            required={
              projection.requiredFutureClasses
            }
          />
        )}

        {detailed &&
          projection.hasRecords && (
            <div className="space-y-2">
              <p className="text-sm font-semibold">
                Recovery Milestones
              </p>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      {[
                        "Target",
                        "Lectures",
                        "College days",
                        "Estimated date",
                      ].map((label) => (
                        <th
                          key={label}
                          className="whitespace-nowrap p-2"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {milestones.map((m) => (
                      <tr
                        key={m.target}
                        className={
                          m.target === target
                            ? "bg-indigo-50 font-semibold dark:bg-indigo-950/40"
                            : ""
                        }
                      >
                        <td className="p-2">
                          {m.target}%
                        </td>

                        <td className="p-2">
                          {m.requiredLectures ?? "—"}
                        </td>

                        <td className="p-2">
                          {m.collegeDays ?? "—"}
                        </td>

                        <td className="whitespace-nowrap p-2">
                          {m.requiredLectures === 0
                            ? "Achieved"
                            : m.estimatedDate
                            ? formatReadableDate(
                                m.estimatedDate
                              )
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          Recovery assumes every forecast lecture
          is attended, with no changes to past
          marks. Unmarked and cancelled classes
          are excluded from the current percentage.
          Teaching days use saved timetable
          versions, weekly offs and confirmed
          holidays. A partial teaching day counts
          as one day. The semester has no planned
          end date in this app; all future dates
          are estimates and may extend beyond the
          actual semester.
        </p>
      </CardContent>
    </Card>
  );
}

export function SubjectHealthCard({
  subjects,
  target,
  detailed = false,
  futureLectures = [],
}: {
  subjects: SubjectAttendanceStats[];
  target: number;
  detailed?: boolean;
  futureLectures?: FutureLecture[];
}) {
  const sorted = [...subjects].sort(
    (a, b) =>
      (
        a.totalMarked
          ? a.present / a.totalMarked
          : 2
      ) -
        (
          b.totalMarked
            ? b.present / b.totalMarked
            : 2
        ) ||
      a.subjectName.localeCompare(
        b.subjectName
      )
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>
            Subject Health
          </CardTitle>

          <span className="text-xs text-slate-500">
            Target: {target}%
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {!sorted.length && (
          <p className="text-xs text-slate-500">
            No subjects scheduled yet.
          </p>
        )}

        <div
          className={
            detailed
              ? "grid gap-3 md:grid-cols-2"
              : "space-y-3"
          }
        >
          {sorted.map((subject) => {
            const p = subject.projection;
            const pct = p.percentage;

            const achieved =
              p.status === "met";

            const exact = subject.totalMarked
              ? (100 * subject.present) /
                subject.totalMarked
              : 0;

            const plan = detailed
              ? estimateRecovery(
                  p.requiredFutureClasses,
                  futureLectures.filter(
                    (l) =>
                      l.subjectId ===
                      subject.subjectId
                  )
                )
              : null;

            return (
              <div
                key={subject.subjectId}
                className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor:
                          subject.color,
                      }}
                    />

                    <p className="min-w-0 break-words text-sm font-semibold">
                      {subject.subjectName}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 text-sm font-bold ${
                      pct === null
                        ? "text-slate-500"
                        : achieved
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {pct === null
                      ? "—"
                      : `${pct}%`}
                  </span>
                </div>

                <div
                  className="relative h-1.5 rounded-full bg-slate-200 dark:bg-slate-800"
                  role={
                    pct === null
                      ? undefined
                      : "progressbar"
                  }
                  aria-label={`${subject.subjectName} attendance`}
                  aria-valuemin={
                    pct === null
                      ? undefined
                      : 0
                  }
                  aria-valuemax={
                    pct === null
                      ? undefined
                      : 100
                  }
                  aria-valuenow={
                    pct === null
                      ? undefined
                      : exact
                  }
                >
                  <div
                    className={`h-full rounded-full ${
                      achieved
                        ? "bg-emerald-500"
                        : "bg-red-500"
                    }`}
                    style={{
                      width: `${exact}%`,
                    }}
                  />

                  <span
                    className="absolute -top-0.5 h-2.5 w-px bg-slate-600 dark:bg-slate-300"
                    style={{
                      left: `calc(${target}% - 1px)`,
                    }}
                    title={`Target ${target}%`}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                  <span className="text-slate-500">
                    {subject.present} /{" "}
                    {subject.totalMarked} Classes
                  </span>

                  <span
                    className={
                      pct === null
                        ? "text-slate-500"
                        : achieved
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-amber-600 dark:text-amber-400"
                    }
                  >
                    {pct === null
                      ? "No records"
                      : achieved
                      ? `${p.allowedMissedClasses ?? 0} safe to miss`
                      : p.requiredFutureClasses === null
                      ? "Not recoverable"
                      : `+${p.requiredFutureClasses} lectures needed`}
                  </span>
                </div>

                {detailed && (
                  <>
                    <p className="text-xs text-slate-500">
                      {p.message}
                    </p>

                    {plan?.estimatedDate && (
                      <p className="text-xs text-slate-500">
                        Estimated: {plan.collegeDays}{" "}
                        subject teaching days ·{" "}
                        {formatReadableDate(
                          plan.estimatedDate
                        )}
                      </p>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        {!detailed && (
          <Link
            href="/attendance"
            className="block rounded-lg border border-slate-200 p-2 text-center text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            View Target Calculator
          </Link>
        )}
      </CardContent>
    </Card>
  );
}