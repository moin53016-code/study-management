import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";
import { addDays, parseISO } from "date-fns";

/**
 * Validates whether an IANA timezone string is supported by Intl.
 */
export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns today's YYYY-MM-DD string in the specified IANA timezone.
 */
export function getTodayDateString(timeZone: string, now: Date = new Date()): string {
  const safeTz = isValidTimezone(timeZone) ? timeZone : "UTC";
  return formatInTimeZone(now, safeTz, "yyyy-MM-dd");
}

/**
 * Converts a local date (YYYY-MM-DD) and local time (HH:mm) in a given IANA timezone
 * into a UTC Date object.
 */
export function localDateTimeToUtc(
  dateStr: string,
  timeStr: string,
  timeZone: string
): Date {
  const safeTz = isValidTimezone(timeZone) ? timeZone : "UTC";
  return fromZonedTime(`${dateStr} ${timeStr}:00`, safeTz);
}

/**
 * Returns the day of week (0 = Sunday .. 6 = Saturday) for a YYYY-MM-DD date string.
 * Because YYYY-MM-DD is a calendar date, noon UTC avoids DST edge shifts.
 */
export function getDayOfWeekFromDateString(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

/**
 * Enumerates YYYY-MM-DD strings inclusively from startDate to endDate.
 */
export function enumerateDateRange(startDate: string, endDate: string): string[] {
  if (startDate > endDate) return [];
  const results: string[] = [];
  let current = parseISO(`${startDate}T12:00:00Z`);
  const end = parseISO(`${endDate}T12:00:00Z`);
  while (current <= end) {
    results.push(current.toISOString().slice(0, 10));
    current = addDays(current, 1);
  }
  return results;
}

/**
 * Adds N calendar days to a YYYY-MM-DD string.
 */
export function addDaysToDateString(dateStr: string, days: number): string {
  const d = parseISO(`${dateStr}T12:00:00Z`);
  return addDays(d, days).toISOString().slice(0, 10);
}

/**
 * Formats HH:mm in 12h or 24h style.
 */
export function formatTimeDisplay(
  timeStr: string,
  format: "12h" | "24h" = "12h"
): string {
  const [hStr, mStr] = timeStr.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return timeStr;
  if (format === "24h") {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

/**
 * Formats a YYYY-MM-DD string into a calm human-readable date like "8 Dec 2026".
 */
export function formatReadableDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

/**
 * Checks if a given UTC timestamp falls inside a user's quiet hours in their timezone.
 * Supports overnight spans like 22:00 -> 07:00.
 */
export function isWithinQuietHours(
  nowUtc: Date,
  timeZone: string,
  quietStart: string | null | undefined,
  quietEnd: string | null | undefined
): boolean {
  if (!quietStart || !quietEnd) return false;
  const safeTz = isValidTimezone(timeZone) ? timeZone : "UTC";
  const zoned = toZonedTime(nowUtc, safeTz);
  const currentMinutes = zoned.getHours() * 60 + zoned.getMinutes();

  const [sh, sm] = quietStart.split(":").map(Number);
  const [eh, em] = quietEnd.split(":").map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return false;

  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;

  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return currentMinutes >= startMin && currentMinutes < endMin;
  }
  // Overnight quiet hours (e.g. 22:00 to 07:00)
  return currentMinutes >= startMin || currentMinutes < endMin;
}
