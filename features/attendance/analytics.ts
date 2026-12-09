import {
  calculateTargetProjection,
} from "@/features/attendance/calculations";

import {
  buildRegularOccurrenceDrafts,
} from "@/features/timetable/schedule-engine";

import {
  addDaysToDateString,
  getDayOfWeekFromDateString,
  getTodayDateString,
} from "@/lib/dates/timezone";

import type {
  AttendanceRecord,
  DatedClassOccurrence,
  Holiday,
  Semester,
  TimetableVersion,
  WeeklyClassSlot,
} from "@/lib/types/domain";

type AttendanceMark = Pick<
  AttendanceRecord,
  "occurrenceId" | "status"
>;

export interface WeeklyDayAttendance {
  date: string;
  label: string;
  present: number;
  absent: number;
  total: number;
  percentage: number | null;
  isFuture: boolean;
}

export interface WeeklyAttendance {
  startDate: string;
  endDate: string;
  present: number;
  absent: number;
  total: number;
  percentage: number | null;
  days: WeeklyDayAttendance[];
}

const WEEKDAYS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
];

export function getAttendancePercentage(
  present: number,
  absent: number
): number | null {
  const total = present + absent;

  return total > 0
    ? (present / total) * 100
    : null;
}

export function getWeeklyAttendance(
  occurrences: DatedClassOccurrence[],
  attendanceRecords: AttendanceMark[],
  today: string
): WeeklyAttendance {
  const dayOfWeek = getDayOfWeekFromDateString(today);

  // Monday is the beginning of the academic week.
  const mondayOffset = (dayOfWeek + 6) % 7;

  const startDate = addDaysToDateString(
    today,
    -mondayOffset
  );

  const endDate = addDaysToDateString(startDate, 5);

  const attendanceMap = new Map(
    attendanceRecords.map((record) => [
      record.occurrenceId,
      record.status,
    ])
  );

  const days: WeeklyDayAttendance[] = WEEKDAYS.map(
    (label, index) => ({
      date: addDaysToDateString(startDate, index),
      label,
      present: 0,
      absent: 0,
      total: 0,
      percentage: null,
      isFuture:
        addDaysToDateString(startDate, index) > today,
    })
  );

  const byDate = new Map(
    days.map((day) => [day.date, day])
  );

  for (const occurrence of occurrences) {
    if (
      occurrence.deletedAt ||
      occurrence.status !== "scheduled" ||
      occurrence.classDate > today
    ) {
      continue;
    }

    const day = byDate.get(occurrence.classDate);

    if (!day) continue;

    const status = attendanceMap.get(occurrence.id);

    if (status === "present") {
      day.present += 1;
    } else if (status === "absent") {
      day.absent += 1;
    }
  }

  let present = 0;
  let absent = 0;

  for (const day of days) {
    day.total = day.present + day.absent;

    day.percentage = getAttendancePercentage(
      day.present,
      day.absent
    );

    present += day.present;
    absent += day.absent;
  }

  return {
    startDate,
    endDate,
    present,
    absent,
    total: present + absent,
    percentage: getAttendancePercentage(present, absent),
    days,
  };
}

export interface ForecastLecture {
  date: string;
  subjectId: string;
  endsAtMs: number;
  source: "existing" | "projected";
}

export interface FutureLecturePlan {
  lectures: ForecastLecture[];
  throughDate: string;
}

export interface RecoveryEstimate {
  requiredLectures: number | null;
  collegeDays: number | null;
  recoveryDate: string | null;
  availableLectures: number;
  exceedsForecast: boolean;
}

export const FORECAST_HORIZON_DAYS = 730;

function regularClassKey(item: {
  classDate: string;
  subjectId: string;
  startTime: string;
  endTime: string;
}) {
  return [
    item.classDate,
    item.subjectId,
    item.startTime,
    item.endTime,
  ].join("|");
}

export function buildFutureLecturePlan(params: {
  semester: Semester;
  versions: TimetableVersion[];
  slots: WeeklyClassSlot[];
  holidays: Holiday[];
  occurrences: DatedClassOccurrence[];
  attendanceRecords: AttendanceMark[];
  now?: Date;
  horizonDays?: number;
}): FutureLecturePlan {
  const {
    semester,
    versions,
    slots,
    holidays,
    occurrences,
    attendanceRecords,
    now = new Date(),
    horizonDays = FORECAST_HORIZON_DAYS,
  } = params;

  const today = getTodayDateString(
    semester.timezone,
    now
  );

  const safeHorizon = Number.isFinite(horizonDays)
    ? Math.min(
        FORECAST_HORIZON_DAYS,
        Math.max(0, Math.floor(horizonDays))
      )
    : FORECAST_HORIZON_DAYS;

  const throughDate = addDaysToDateString(
    today,
    safeHorizon
  );

  if (semester.status !== "active") {
    return { lectures: [], throughDate };
  }

  const semesterOccurrences = occurrences.filter(
    (occurrence) =>
      occurrence.semesterId === semester.id &&
      !occurrence.deletedAt
  );

  const semesterVersions = versions.filter(
    (version) => version.semesterId === semester.id
  );

  const semesterSlots = slots.filter(
    (slot) => slot.semesterId === semester.id
  );

  const semesterHolidays = holidays.filter(
    (holiday) => holiday.semesterId === semester.id
  );

  const attendanceMap = new Map(
    attendanceRecords.map((record) => [
      record.occurrenceId,
      record.status,
    ])
  );

  const nowMs = now.getTime();

  const lectures: ForecastLecture[] = [];

  // Respect existing occurrences, including extra classes.
  // Do not count a marked class a second time.
  for (const occurrence of semesterOccurrences) {
    if (
      occurrence.status !== "scheduled" ||
      occurrence.classDate < today ||
      occurrence.classDate > throughDate ||
      occurrence.classDate < semester.startDate
    ) {
      continue;
    }

    const endsAtMs = new Date(
      occurrence.endsAtUtc
    ).getTime();

    if (!Number.isFinite(endsAtMs) || endsAtMs <= nowMs) {
      continue;
    }

    const attendance = attendanceMap.get(occurrence.id);

    if (
      attendance === "present" ||
      attendance === "absent"
    ) {
      continue;
    }

    lectures.push({
      date: occurrence.classDate,
      subjectId: occurrence.subjectId,
      endsAtMs,
      source: "existing",
    });
  }

  // Match the server's duplicate-prevention behavior.
  // Cancelled and holiday-excluded occurrences also block
  // replacement drafts for the same regular class.
  const existingRegularKeys = new Set(
    semesterOccurrences
      .filter((occurrence) => !occurrence.isExtra)
      .map(regularClassKey)
  );

  const drafts = buildRegularOccurrenceDrafts({
    semester,
    versions: semesterVersions,
    slots: semesterSlots,
    holidays: semesterHolidays,
    existingOccurrences: semesterOccurrences,
    fromDate: today,
    toDate: throughDate,
  });

  for (const draft of drafts) {
    const key = regularClassKey(draft);

    if (
      draft.status !== "scheduled" ||
      existingRegularKeys.has(key)
    ) {
      continue;
    }

    existingRegularKeys.add(key);

    const endsAtMs = draft.endsAtUtc.getTime();

    if (!Number.isFinite(endsAtMs) || endsAtMs <= nowMs) {
      continue;
    }

    lectures.push({
      date: draft.classDate,
      subjectId: draft.subjectId,
      endsAtMs,
      source: "projected",
    });
  }

  lectures.sort(
    (a, b) =>
      a.endsAtMs - b.endsAtMs ||
      a.date.localeCompare(b.date)
  );

  return {
    lectures,
    throughDate,
  };
}

export function estimateRecovery(
  requiredLectures: number | null,
  lectures: ForecastLecture[]
): RecoveryEstimate {
  if (requiredLectures === null) {
    return {
      requiredLectures: null,
      collegeDays: null,
      recoveryDate: null,
      availableLectures: lectures.length,
      exceedsForecast: false,
    };
  }

  if (requiredLectures <= 0) {
    return {
      requiredLectures: 0,
      collegeDays: 0,
      recoveryDate: null,
      availableLectures: lectures.length,
      exceedsForecast: false,
    };
  }

  if (requiredLectures > lectures.length) {
    return {
      requiredLectures,
      collegeDays: null,
      recoveryDate: null,
      availableLectures: lectures.length,
      exceedsForecast: true,
    };
  }

  const needed = lectures.slice(0, requiredLectures);

  const collegeDays = new Set(
    needed.map((lecture) => lecture.date)
  ).size;

  return {
    requiredLectures,
    collegeDays,
    recoveryDate: needed[needed.length - 1].date,
    availableLectures: lectures.length,
    exceedsForecast: false,
  };
}

export function getRecoveryMilestones(
  present: number,
  absent: number,
  targetPercent: number,
  lectures: ForecastLecture[],
  unmarkedEnded = 0
) {
  const targets = Array.from(
    new Set([
      30,
      40,
      50,
      60,
      70,
      75,
      80,
      90,
      targetPercent,
    ])
  )
    .filter(
      (target) =>
        Number.isInteger(target) &&
        target >= 1 &&
        target <= 100
    )
    .sort((a, b) => a - b);

  return targets.map((target) => {
    const projection = calculateTargetProjection(
      present,
      absent,
      target,
      unmarkedEnded
    );

    return {
      target,
      status: projection.status,
      ...estimateRecovery(
        projection.requiredFutureClasses,
        lectures
      ),
    };
  });
}

export function getProjectedAttendance(
  present: number,
  absent: number,
  futurePresent: number
): number | null {
  const future = Math.max(
    0,
    Math.floor(futurePresent)
  );

  return getAttendancePercentage(
    present + future,
    absent
  );
}