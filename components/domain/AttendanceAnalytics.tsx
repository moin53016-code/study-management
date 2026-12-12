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
  const [selectedDate, setSelectedDate] = React.useState<string | null>(null);
  const selected = days.find(day => day.date === selectedDate);
  const shownPercentage = selected ? selected.percentage : percentage;
  return (
    <Card className="min-w-0">
      <CardHeader className="pb-1">
        <div className="flex min-w-0 items-start justify-between gap-1">
          <CardTitle className="min-w-0 text-xs font-medium uppercase tracking-wider">
            Weekly Attendance
          </CardTitle>
          <button type="button" onClick={() => setSelectedDate(null)} disabled={!selected} className={`shrink-0 rounded p-1 text-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400 ${selected ? "" : "invisible"}`} aria-label="Show full week" title="Show full week">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </CardHeader>

      <CardContent className="space-y-2">
        <div role="status" className="flex flex-wrap items-baseline justify-between gap-1">
          <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
            {shownPercentage === null
              ? "—"
              : `${shownPercentage}%`}
          </p>

          <p className="text-[11px] text-slate-500">
            {selected ? selected.present : present}/{selected ? selected.total : total} classes
          </p>
        </div>

        <div
          className="grid grid-cols-6 gap-1"
          aria-label="Monday to Saturday attendance"
        >
          {days.map((day) => (
            <button
              type="button"
              key={day.date}
              aria-pressed={selectedDate === day.date}
              aria-label={`${day.label}: ${day.present} of ${day.total} classes, ${day.percentage === null ? "no attendance" : day.percentage + "%"}`}
              onClick={() => setSelectedDate(previous => previous === day.date ? null : day.date)}
              className={`min-w-0 rounded-md px-0.5 py-1 text-center focus-visible:ring-2 focus-visible:ring-indigo-500 ${selectedDate === day.date ? "bg-indigo-100 dark:bg-indigo-950" : ""}`}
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

              <p className={`mt-1 text-[9px] sm:text-[10px] ${selectedDate === day.date ? "font-bold text-indigo-600 dark:text-indigo-300" : "text-slate-500"}`}>
                {day.label}
              </p>
            </button>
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
  const width = 320;
  const left = 36;
  const right = 16;
  const top = 16;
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

  const [selectedLecture, setSelectedLecture] = React.useState<number | null>(null);
  const selected = Math.min(max, selectedLecture ?? (required ?? 0));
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
        viewBox="0 0 320 180"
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
              fontSize="10"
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

        <circle cx={x(selected)} cy={y(projectedAttendance(present, absent, selected) ?? 0)} r="4" fill="#818cf8" stroke="currentColor" strokeWidth="1"/>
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

      <label className="block text-xs text-slate-500">Future attended lectures: {selected}<input aria-label="Future attended lectures" type="range" min={0} max={max} value={selected} onChange={e=>setSelectedLecture(Number(e.target.value))} className="block w-full accent-indigo-500"/></label>
      <p role="status" className="text-sm font-semibold">Projected: {(projectedAttendance(present,absent,selected) ?? 0).toFixed(1)}%</p>
    </div>
  );
}

function AttendanceProgressGraph({ points, target }: { points: AttendanceProgressPoint[]; target: number }) {
  const left = 36, right = 304, top = 16, bottom = 150;
  const [selectedDate,setSelectedDate] = React.useState<string | null>(null);
  const selected = points.find(p=>p.date===selectedDate);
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
        <svg viewBox="0 0 320 180" className="w-full text-slate-500 dark:text-slate-400" role="img" aria-label={`Actual attendance progress, current ${last.percentage.toFixed(1)}%, target ${target}%`}>
          {[0, 25, 50, 75, 100].map(n => (
            <g key={n}>
              <line x1={left} x2={right} y1={y(n)} y2={y(n)} stroke="currentColor" strokeOpacity="0.2" strokeDasharray="4 4" />
              <text x={left - 6} y={y(n) + 4} textAnchor="end" fontSize="10" fill="currentColor">{n}%</text>
            </g>
          ))}
          {points.length > 1 && <polygon points={`${x(first.date)},${bottom} ${line} ${x(last.date)},${bottom}`} fill="#818cf8" opacity="0.10" />}
          <line x1={left} x2={right} y1={y(target)} y2={y(target)} stroke="#10b981" strokeWidth="1.5" strokeDasharray="6 4" />
          <polyline points={line} fill="none" stroke="#818cf8" strokeWidth="3" strokeLinejoin="round" />
          {points.map((point, i) => <circle key={point.date} cx={x(point.date)} cy={y(point.percentage)} r={point.date === selectedDate || i === points.length - 1 ? 4 : 2} fill="#818cf8"><title>{point.date}: {point.percentage.toFixed(1)}% ({point.present}/{point.present + point.absent})</title></circle>)}
          {tickIndexes.map(i => <text key={points[i].date} x={x(points[i].date)} y="168" textAnchor={i === 0 && points.length > 1 ? "start" : i === points.length - 1 && points.length > 1 ? "end" : "middle"} fontSize="9" fill="currentColor">{new Date(points[i].date + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</text>)}
        </svg>
      )}
      {last && <label className="block text-xs text-slate-500">Attendance date<input type="range" aria-label="Attendance date" min={0} max={Math.max(0,points.length-1)} value={selected ? points.indexOf(selected) : points.length-1} onChange={e=>setSelectedDate(points[Number(e.target.value)]?.date ?? null)} className="block w-full accent-indigo-500"/></label>}
      {last && <p role="status" className="text-xs font-medium">{formatReadableDate((selected ?? last).date)} · {(selected ?? last).present}/{(selected ?? last).present+(selected ?? last).absent} classes · {(selected ?? last).percentage.toFixed(1)}%</p>}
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

        <p className="text-[11px] text-slate-500">Estimates assume all future classes are attended.</p>
      </CardContent>
    </Card>
  );
}

export function SubjectHealthCard({ subjects, detailed = false }: {
  subjects: SubjectAttendanceStats[];
  target?: number;
  detailed?: boolean;
  futureLectures?: FutureLecture[];
}) {
  const sorted = [...subjects].sort((a,b)=>a.subjectName.localeCompare(b.subjectName));
  return <Card className="min-w-0">
    <CardHeader><CardTitle>Subject Health</CardTitle></CardHeader>
    <CardContent>
      {!sorted.length && <p className="text-xs text-slate-500">No subjects scheduled yet.</p>}
      <div className={detailed ? "grid gap-2 md:grid-cols-2" : "space-y-2"}>
        {sorted.map(subject => <div key={subject.subjectId} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{backgroundColor:subject.color}}/><span className="min-w-0 break-words text-sm font-semibold">{subject.subjectName}</span></div>
          <span className="shrink-0 text-xs font-medium tabular-nums text-slate-600 dark:text-slate-300">{subject.present} / {subject.totalMarked} classes</span>
        </div>)}
      </div>
    </CardContent>
  </Card>;
}
