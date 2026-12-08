import type {
  AttendanceRecord,
  AttendanceStatus,
  DatedClassOccurrence,
  OccurrenceLifecycle,
} from "@/lib/types/domain";

export interface TargetProjection {
  hasRecords: boolean;
  percentage: number | null;
  targetPercent: number;
  status: "no_records" | "met" | "below" | "unrecoverable_100";
  requiredFutureClasses: number | null;
  allowedMissedClasses: number | null;
  message: string;
  hasIncompleteUnmarked: boolean;
}

export interface SubjectAttendanceStats {
  subjectId: string;
  subjectName: string;
  color: string;
  present: number;
  absent: number;
  unmarkedEnded: number;
  upcoming: number;
  cancelled: number;
  holidayExcluded: number;
  extraCount: number;
  totalMarked: number;
  projection: TargetProjection;
}

export interface OverallAttendanceSummary {
  present: number;
  absent: number;
  unmarkedEnded: number;
  upcoming: number;
  cancelled: number;
  holidayExcluded: number;
  extraCount: number;
  totalMarked: number;
  projection: TargetProjection;
  subjects: SubjectAttendanceStats[];
}

/**
 * Determines the lifecycle state of a dated class occurrence.
 */
export function getOccurrenceLifecycle(
  occ: Pick<DatedClassOccurrence, "status" | "startsAtUtc" | "endsAtUtc">,
  attendanceStatus: AttendanceStatus,
  now: Date = new Date()
): OccurrenceLifecycle {
  if (occ.status === "cancelled") return "cancelled";
  if (occ.status === "holiday_excluded") return "holiday_excluded";

  if (attendanceStatus === "present") return "present";
  if (attendanceStatus === "absent") return "absent";

  const nowMs = now.getTime();
  const startMs = new Date(occ.startsAtUtc).getTime();
  const endMs = new Date(occ.endsAtUtc).getTime();

  if (nowMs < startMs) return "upcoming";
  if (nowMs < endMs) return "in_progress";
  return "ended_unmarked";
}

/**
 * Class attendance can be marked only AFTER that class ends and when it is scheduled.
 */
export function canMarkAttendance(
  occ: Pick<DatedClassOccurrence, "status" | "endsAtUtc" | "deletedAt">,
  now: Date = new Date()
): { allowed: boolean; reason?: string } {
  if (occ.deletedAt) {
    return { allowed: false, reason: "Class occurrence was removed." };
  }
  if (occ.status === "cancelled") {
    return { allowed: false, reason: "Cancelled classes cannot be marked." };
  }
  if (occ.status === "holiday_excluded") {
    return { allowed: false, reason: "Holiday-excluded classes cannot be marked." };
  }
  if (new Date(occ.endsAtUtc).getTime() > now.getTime()) {
    return {
      allowed: false,
      reason: "Attendance can only be marked after the class ends.",
    };
  }
  return { allowed: true };
}

/**
 * Pure integer-arithmetic calculation for attendance percentage, required classes, and safe margin.
 */
export function calculateTargetProjection(
  present: number,
  absent: number,
  targetPercent: number,
  unmarkedEnded: number = 0
): TargetProjection {
  const safeTarget = Math.min(100, Math.max(1, Math.round(targetPercent)));
  const totalMarked = present + absent;
  const hasIncompleteUnmarked = unmarkedEnded > 0;

  if (totalMarked === 0) {
    return {
      hasRecords: false,
      percentage: null,
      targetPercent: safeTarget,
      status: "no_records",
      requiredFutureClasses: null,
      allowedMissedClasses: null,
      message: hasIncompleteUnmarked
        ? `No attendance recorded yet (${unmarkedEnded} ended class${unmarkedEnded === 1 ? "" : "es"} unmarked).`
        : "No attendance recorded",
      hasIncompleteUnmarked,
    };
  }

  const percentage = Math.round((present / totalMarked) * 100);
  const meetsTarget = present * 100 >= safeTarget * totalMarked;

  if (safeTarget === 100 && absent > 0) {
    return {
      hasRecords: true,
      percentage,
      targetPercent: safeTarget,
      status: "unrecoverable_100",
      requiredFutureClasses: null,
      allowedMissedClasses: 0,
      message:
        "Exact 100% cannot be recovered by adding a finite number of attended classes because an absence has already been recorded.",
      hasIncompleteUnmarked,
    };
  }

  if (meetsTarget) {
    // Largest integer y >= 0 such that P / (T + y) >= target / 100
    // => 100 * P >= target * T + target * y
    // => y = floor((100 * P - target * T) / target)
    const margin = Math.floor((100 * present - safeTarget * totalMarked) / safeTarget);
    const suffix = hasIncompleteUnmarked
      ? ` (estimate based on marked classes; ${unmarkedEnded} unmarked)`
      : "";
    return {
      hasRecords: true,
      percentage,
      targetPercent: safeTarget,
      status: "met",
      requiredFutureClasses: 0,
      allowedMissedClasses: margin,
      message:
        margin === 0
          ? `On target (${safeTarget}%). You cannot miss the next class without dropping below ${safeTarget}%${suffix}.`
          : `On target (${safeTarget}%). You can miss up to ${margin} more class${margin === 1 ? "" : "es"} and stay at or above ${safeTarget}%${suffix}.`,
      hasIncompleteUnmarked,
    };
  }

  // Smallest integer x >= 1 such that (P + x) / (T + x) >= target / 100
  // => x * (100 - target) >= target * T - 100 * P
  const numerator = safeTarget * totalMarked - 100 * present;
  const denominator = 100 - safeTarget;
  const required = Math.ceil(numerator / denominator);
  const suffix = hasIncompleteUnmarked
    ? ` (estimate excludes ${unmarkedEnded} unmarked class${unmarkedEnded === 1 ? "" : "es"})`
    : "";

  return {
    hasRecords: true,
    percentage,
    targetPercent: safeTarget,
    status: "below",
    requiredFutureClasses: required,
    allowedMissedClasses: 0,
    message: `Attend ${required} consecutive class${required === 1 ? "" : "es"} to reach ${safeTarget}%${suffix}.`,
    hasIncompleteUnmarked,
  };
}

/**
 * Computes overall and per-subject attendance statistics from occurrences & attendance records.
 * Overall percentage uses total Present and total Absent counts (not average of subject percentages).
 */
export function computeAttendanceSummary(
  occurrences: DatedClassOccurrence[],
  attendanceRecords: Pick<AttendanceRecord, "occurrenceId" | "status">[],
  targetPercent: number,
  now: Date = new Date()
): OverallAttendanceSummary {
  const attendanceByOcc = new Map<string, AttendanceStatus>();
  for (const rec of attendanceRecords) {
    attendanceByOcc.set(rec.occurrenceId, rec.status);
  }

  const subjectBuckets = new Map<
    string,
    {
      subjectId: string;
      subjectName: string;
      color: string;
      present: number;
      absent: number;
      unmarkedEnded: number;
      upcoming: number;
      cancelled: number;
      holidayExcluded: number;
      extraCount: number;
    }
  >();

  let totalPresent = 0;
  let totalAbsent = 0;
  let totalUnmarkedEnded = 0;
  let totalUpcoming = 0;
  let totalCancelled = 0;
  let totalHolidayExcluded = 0;
  let totalExtra = 0;

  for (const occ of occurrences) {
    if (occ.deletedAt) continue;

    let bucket = subjectBuckets.get(occ.subjectId);
    if (!bucket) {
      bucket = {
        subjectId: occ.subjectId,
        subjectName: occ.subjectNameSnapshot,
        color: occ.color,
        present: 0,
        absent: 0,
        unmarkedEnded: 0,
        upcoming: 0,
        cancelled: 0,
        holidayExcluded: 0,
        extraCount: 0,
      };
      subjectBuckets.set(occ.subjectId, bucket);
    }

    if (occ.isExtra && occ.status === "scheduled") {
      bucket.extraCount += 1;
      totalExtra += 1;
    }

    const attStatus = attendanceByOcc.get(occ.id) ?? "unmarked";
    const lifecycle = getOccurrenceLifecycle(occ, attStatus, now);

    switch (lifecycle) {
      case "present":
        bucket.present += 1;
        totalPresent += 1;
        break;
      case "absent":
        bucket.absent += 1;
        totalAbsent += 1;
        break;
      case "ended_unmarked":
        bucket.unmarkedEnded += 1;
        totalUnmarkedEnded += 1;
        break;
      case "upcoming":
      case "in_progress":
        bucket.upcoming += 1;
        totalUpcoming += 1;
        break;
      case "cancelled":
        bucket.cancelled += 1;
        totalCancelled += 1;
        break;
      case "holiday_excluded":
        bucket.holidayExcluded += 1;
        totalHolidayExcluded += 1;
        break;
    }
  }

  const subjects: SubjectAttendanceStats[] = Array.from(subjectBuckets.values())
    .map((b) => ({
      ...b,
      totalMarked: b.present + b.absent,
      projection: calculateTargetProjection(
        b.present,
        b.absent,
        targetPercent,
        b.unmarkedEnded
      ),
    }))
    .sort((a, b) => a.subjectName.localeCompare(b.subjectName));

  return {
    present: totalPresent,
    absent: totalAbsent,
    unmarkedEnded: totalUnmarkedEnded,
    upcoming: totalUpcoming,
    cancelled: totalCancelled,
    holidayExcluded: totalHolidayExcluded,
    extraCount: totalExtra,
    totalMarked: totalPresent + totalAbsent,
    projection: calculateTargetProjection(
      totalPresent,
      totalAbsent,
      targetPercent,
      totalUnmarkedEnded
    ),
    subjects,
  };
}
