import type {
  AttendanceRecord,
  DatedClassOccurrence,
  Holiday,
  Semester,
  TimetableVersion,
  WeeklyClassSlot,
} from "@/lib/types/domain";

import {
  calculateTargetProjection,
  getOccurrenceLifecycle,
} from "@/features/attendance/calculations";

import {
  buildRegularOccurrenceDrafts,
} from "@/features/timetable/schedule-engine";

import {
  getTodayDateString,
  getDayOfWeekFromDateString,
  addDaysToDateString,
} from "@/lib/dates/timezone";

type Mark = Pick<
  AttendanceRecord,
  "occurrenceId" | "status"
>;

export const RECOVERY_HORIZON_DAYS = 366;

export interface WeeklyAttendanceDay {
  date: string;
  label: string;
  present: number;
  absent: number;
  total: number;
  percentage: number | null;
}

// Monday to Saturday in semester timezone.
// No recorded attendance is null, not 0%.
export function getWeeklyAttendance(
  occurrences: DatedClassOccurrence[],
  records: Mark[],
  timezone: string,
  now = new Date()
) {
  const today = getTodayDateString(timezone, now);

  const monday = addDaysToDateString(
    today,
    -((getDayOfWeekFromDateString(today) + 6) % 7)
  );

  const days: WeeklyAttendanceDay[] = [
    "Mon",
    "Tue",
    "Wed",
    "Thu",
    "Fri",
    "Sat",
  ].map((label, index) => ({
    date: addDaysToDateString(monday, index),
    label,
    present: 0,
    absent: 0,
    total: 0,
    percentage: null,
  }));

  const byDate = new Map(
    days.map((day) => [day.date, day])
  );

  const marks = new Map(
    records.map((record) => [
      record.occurrenceId,
      record.status,
    ])
  );

  for (const occ of occurrences) {
    if (occ.deletedAt || occ.classDate > today) {
      continue;
    }

    const day = byDate.get(occ.classDate);

    if (!day) continue;

    const lifecycle = getOccurrenceLifecycle(
      occ,
      marks.get(occ.id) ?? "unmarked",
      now
    );

    if (lifecycle === "present") {
      day.present++;
    } else if (lifecycle === "absent") {
      day.absent++;
    }
  }

  for (const day of days) {
    day.total = day.present + day.absent;

    day.percentage = day.total
      ? Math.round((100 * day.present) / day.total)
      : null;
  }

  const present = days.reduce(
    (sum, day) => sum + day.present,
    0
  );

  const absent = days.reduce(
    (sum, day) => sum + day.absent,
    0
  );

  const total = present + absent;

  return {
    startDate: monday,
    endDate: days[5].date,
    days,
    present,
    absent,
    total,
    percentage: total
      ? Math.round((100 * present) / total)
      : null,
  };
}

export interface AttendanceProgressPoint {
  date: string;
  present: number;
  absent: number;
  percentage: number;
}

/** Cumulative actual attendance, grouped by class date rather than forecast. */
export function getAttendanceProgress(
  occurrences: DatedClassOccurrence[],
  records: Mark[],
  now = new Date()
): AttendanceProgressPoint[] {
  const marks = new Map(records.map(record => [record.occurrenceId, record.status]));
  const days = new Map<string, { present: number; absent: number }>();
  for (const occ of occurrences) {
    if (occ.deletedAt) continue;
    const status = getOccurrenceLifecycle(occ, marks.get(occ.id) ?? "unmarked", now);
    if (status !== "present" && status !== "absent") continue;
    const counts = days.get(occ.classDate) ?? { present: 0, absent: 0 };
    counts[status]++;
    days.set(occ.classDate, counts);
  }
  let present = 0;
  let absent = 0;
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, counts]) => {
    present += counts.present;
    absent += counts.absent;
    return { date, present, absent, percentage: 100 * present / (present + absent) };
  });
}

export interface FutureScheduleInput {
  semester: Semester;
  versions: TimetableVersion[];
  slots: WeeklyClassSlot[];
  holidays: Holiday[];
  occurrences: DatedClassOccurrence[];
  attendanceRecords: Mark[];
  now?: Date;
  horizonDays?: number;
}

export interface FutureLecture {
  date: string;
  subjectId: string;
  startsAt: number;
}

function regularKey(occ: {
  classDate: string;
  subjectId: string;
  startTime: string;
  endTime: string;
}) {
  return [
    occ.classDate,
    occ.subjectId,
    occ.startTime.slice(0, 5),
    occ.endTime.slice(0, 5),
  ].join("|");
}

/**
 * Read-only timetable forecast.
 *
 * Existing occurrences take precedence over drafts.
 * Cancelled and holiday-excluded classes are ignored.
 * Old timetable version duplicates are prevented.
 *
 * No database records are created.
 */
export function buildFutureLectures(
  input: FutureScheduleInput
): FutureLecture[] {
  const { semester } = input;

  if (semester.status !== "active") {
    return [];
  }

  const now = input.now ?? new Date();

  const today = getTodayDateString(
    semester.timezone,
    now
  );

  const requested =
    input.horizonDays ?? RECOVERY_HORIZON_DAYS;

  const horizon = Number.isFinite(requested)
    ? Math.min(
        RECOVERY_HORIZON_DAYS,
        Math.max(0, Math.floor(requested))
      )
    : RECOVERY_HORIZON_DAYS;

  const through = addDaysToDateString(
    today,
    horizon
  );

  const existing = input.occurrences.filter(
    (o) =>
      o.semesterId === semester.id &&
      !o.deletedAt
  );

  const regular = new Set(
    existing
      .filter((o) => !o.isExtra)
      .map(regularKey)
  );

  const marks = new Map(
    input.attendanceRecords.map((r) => [
      r.occurrenceId,
      r.status,
    ])
  );

  const future: FutureLecture[] = [];

  for (const o of existing) {
    const startsAt = new Date(
      o.startsAtUtc
    ).getTime();

    if (
      o.classDate < today ||
      o.classDate > through ||
      o.status !== "scheduled" ||
      !Number.isFinite(startsAt) ||
      startsAt < now.getTime() ||
      (marks.get(o.id) ?? "unmarked") !==
        "unmarked"
    ) {
      continue;
    }

    future.push({
      date: o.classDate,
      subjectId: o.subjectId,
      startsAt,
    });
  }

  const drafts = buildRegularOccurrenceDrafts({
    semester,

    versions: input.versions.filter(
      (v) => v.semesterId === semester.id
    ),

    slots: input.slots.filter(
      (s) => s.semesterId === semester.id
    ),

    holidays: input.holidays.filter(
      (h) =>
        h.semesterId === semester.id &&
        !h.deletedAt
    ),

    existingOccurrences: existing,
    fromDate: today,
    toDate: through,
  });

  for (const draft of drafts) {
    const startsAt =
      draft.startsAtUtc.getTime();

    const key = regularKey(draft);

    if (
      draft.status !== "scheduled" ||
      startsAt < now.getTime() ||
      regular.has(key)
    ) {
      continue;
    }

    regular.add(key);

    future.push({
      date: draft.classDate,
      subjectId: draft.subjectId,
      startsAt,
    });
  }

  return future.sort(
    (a, b) => a.startsAt - b.startsAt
  );
}

export function estimateRecovery(
  requiredLectures: number | null,
  lectures: FutureLecture[]
) {
  if (requiredLectures === 0) {
    return {
      requiredLectures,
      collegeDays: 0,
      estimatedDate: null,
    };
  }

  if (
    requiredLectures === null ||
    requiredLectures > lectures.length ||
    requiredLectures < 0
  ) {
    return {
      requiredLectures,
      collegeDays: null,
      estimatedDate: null,
    };
  }

  const used = lectures.slice(
    0,
    requiredLectures
  );

  return {
    requiredLectures,

    collegeDays: new Set(
      used.map((l) => l.date)
    ).size,

    estimatedDate:
      used[used.length - 1]?.date ?? null,
  };
}

export function getRecoveryMilestones(
  present: number,
  absent: number,
  target: number,
  lectures: FutureLecture[]
) {
  const targets = [
    ...new Set([
      30,
      40,
      50,
      60,
      70,
      75,
      80,
      90,
      target,
    ]),
  ].sort((a, b) => a - b);

  return targets.map((t) => ({
    target: t,

    ...estimateRecovery(
      calculateTargetProjection(
        present,
        absent,
        t
      ).requiredFutureClasses,

      lectures
    ),
  }));
}

export function projectedAttendance(
  present: number,
  absent: number,
  extra: number
): number | null {
  const added = Math.max(
    0,
    Math.floor(extra)
  );

  const total = present + absent + added;

  return total
    ? (100 * (present + added)) / total
    : null;
}