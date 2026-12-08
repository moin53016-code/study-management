import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type {
  AttendanceRecord,
  DatedClassOccurrence,
  Profile,
  Semester,
} from "@/lib/types/domain";
import {
  computeAttendanceSummary,
  getOccurrenceLifecycle,
} from "@/features/attendance/calculations";
import { formatReadableDate, formatTimeDisplay } from "@/lib/dates/timezone";

function escapeCsv(val: string | number | null | undefined): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateAttendanceCsv(params: {
  profile: Profile;
  semester: Semester;
  occurrences: DatedClassOccurrence[];
  attendanceRecords: AttendanceRecord[];
  now?: Date;
}): string {
  const now = params.now ?? new Date();
  const summary = computeAttendanceSummary(
    params.occurrences,
    params.attendanceRecords,
    params.semester.targetPercent,
    now
  );

  const attMap = new Map(
    params.attendanceRecords.map((r) => [r.occurrenceId, r.status])
  );

  const sortedOccs = [...params.occurrences]
    .filter((o) => !o.deletedAt)
    .sort((a, b) =>
      a.classDate === b.classDate
        ? a.startTime.localeCompare(b.startTime)
        : a.classDate.localeCompare(b.classDate)
    );

  const startDate = params.semester.startDate;
  const endDate =
    sortedOccs[sortedOccs.length - 1]?.classDate ?? params.semester.startDate;

  const lines: string[] = [];
  lines.push(["Study Management — Attendance Report"].map(escapeCsv).join(","));
  lines.push(["Student", params.profile.displayName || params.profile.email].map(escapeCsv).join(","));
  lines.push(["College", params.profile.college].map(escapeCsv).join(","));
  lines.push(["Course", params.profile.course].map(escapeCsv).join(","));
  lines.push(["Semester", params.semester.name].map(escapeCsv).join(","));
  lines.push(["Date Range", `${startDate} to ${endDate}`].map(escapeCsv).join(","));
  lines.push(["Target %", `${params.semester.targetPercent}%`].map(escapeCsv).join(","));
  lines.push(
    [
      "Overall Attendance",
      summary.projection.percentage !== null
        ? `${summary.projection.percentage}%`
        : "No attendance recorded",
    ]
      .map(escapeCsv)
      .join(",")
  );
  lines.push(
    [
      "Totals (Eligible)",
      `Present: ${summary.present}`,
      `Absent: ${summary.absent}`,
      `Unmarked (Ended): ${summary.unmarkedEnded}`,
    ]
      .map(escapeCsv)
      .join(",")
  );
  lines.push(
    [
      "Excluded / Other",
      `Cancelled: ${summary.cancelled}`,
      `Holiday Excluded: ${summary.holidayExcluded}`,
      `Extra Classes: ${summary.extraCount}`,
    ]
      .map(escapeCsv)
      .join(",")
  );
  lines.push("");

  lines.push(
    ["Subject", "Present", "Absent", "Unmarked", "Cancelled", "Holiday Excluded", "Percentage"]
      .map(escapeCsv)
      .join(",")
  );
  for (const s of summary.subjects) {
    lines.push(
      [
        s.subjectName,
        s.present,
        s.absent,
        s.unmarkedEnded,
        s.cancelled,
        s.holidayExcluded,
        s.projection.percentage !== null ? `${s.projection.percentage}%` : "N/A",
      ]
        .map(escapeCsv)
        .join(",")
    );
  }
  lines.push("");

  lines.push(
    ["Date", "Subject", "Start Time", "End Time", "Type", "Extra", "Room", "Attendance / State"]
      .map(escapeCsv)
      .join(",")
  );

  for (const occ of sortedOccs) {
    const lifecycle = getOccurrenceLifecycle(
      occ,
      attMap.get(occ.id) ?? "unmarked",
      now
    );
    const labelMap: Record<string, string> = {
      present: "Present",
      absent: "Absent",
      ended_unmarked: "Unmarked",
      upcoming: "Upcoming",
      in_progress: "In Progress",
      cancelled: "Cancelled",
      holiday_excluded: "Holiday Excluded",
    };
    lines.push(
      [
        occ.classDate,
        occ.subjectNameSnapshot,
        formatTimeDisplay(occ.startTime, params.profile.timeFormat),
        formatTimeDisplay(occ.endTime, params.profile.timeFormat),
        occ.classType,
        occ.isExtra ? "Extra Class" : "Regular",
        occ.room ?? "",
        labelMap[lifecycle] ?? lifecycle,
      ]
        .map(escapeCsv)
        .join(",")
    );
  }

  return lines.join("\r\n");
}

export function downloadSemesterSummaryPdf(params: {
  profile: Profile;
  semester: Semester;
  occurrences: DatedClassOccurrence[];
  attendanceRecords: AttendanceRecord[];
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const summary = computeAttendanceSummary(
    params.occurrences,
    params.attendanceRecords,
    params.semester.targetPercent,
    now
  );
  const activeOccs = params.occurrences.filter((o) => !o.deletedAt);
  const lastDate =
    activeOccs
      .map((o) => o.classDate)
      .sort()
      .pop() ?? params.semester.startDate;

  const doc = new jsPDF({ unit: "pt", format: "a4" });

  doc.setFontSize(18);
  doc.setTextColor(30, 41, 59);
  doc.text("Study Management — Semester Attendance Summary", 40, 48);

  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Student: ${params.profile.displayName || params.profile.email}  |  ${params.profile.college} (${params.profile.course})`,
    40,
    68
  );
  doc.text(
    `Semester: ${params.semester.name} (${params.semester.status.toUpperCase()})  |  Range: ${formatReadableDate(params.semester.startDate)} – ${formatReadableDate(lastDate)}`,
    40,
    84
  );
  doc.text(
    `Overall Attendance: ${summary.projection.percentage !== null ? `${summary.projection.percentage}%` : "No attendance recorded"} (Target: ${params.semester.targetPercent}%)`,
    40,
    102
  );
  doc.text(
    `Eligible Totals — Present: ${summary.present}, Absent: ${summary.absent}, Unmarked (Ended): ${summary.unmarkedEnded}`,
    40,
    118
  );
  doc.text(
    `Non-counted / Adjustments — Cancelled: ${summary.cancelled}, Holiday Excluded: ${summary.holidayExcluded}, Extra Classes: ${summary.extraCount}`,
    40,
    134
  );

  autoTable(doc, {
    startY: 154,
    head: [
      [
        "Class / Subject",
        "Present",
        "Absent",
        "Unmarked",
        "Cancelled",
        "Holiday",
        "Attendance",
      ],
    ],
    body: summary.subjects.map((s) => [
      s.subjectName,
      String(s.present),
      String(s.absent),
      String(s.unmarkedEnded),
      String(s.cancelled),
      String(s.holidayExcluded),
      s.projection.percentage !== null ? `${s.projection.percentage}%` : "N/A",
    ]),
    styles: { fontSize: 9, cellPadding: 6 },
    headStyles: { fillColor: [79, 70, 229], textColor: 255 },
  });

  const safeName = params.semester.name.replace(/[^a-zA-Z0-9_-]+/g, "-");
  doc.save(`attendance-summary-${safeName}.pdf`);
}
