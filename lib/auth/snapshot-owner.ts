/** Check every ownership field before using a server snapshot in a local account DB. */
import type { BootstrapSnapshot } from "@/features/sync/sync-engine";

export function snapshotBelongsToAccount(snapshot: BootstrapSnapshot, userId: string): boolean {
  if (!snapshot || snapshot.profile?.authUserId !== userId || !Array.isArray(snapshot.semesters)) return false;
  const owned = (rows: unknown): boolean => Array.isArray(rows) && rows.every(row =>
    !!row && typeof row === "object" && (row as { userId?: string }).userId === userId);
  if (!owned(snapshot.semesters)) return false;
  const bundle = snapshot.activeSemesterBundle;
  return bundle === null || (!!bundle && bundle.semester?.userId === userId &&
    [bundle.subjects, bundle.versions, bundle.slots, bundle.holidays, bundle.occurrences, bundle.attendanceRecords].every(owned));
}
