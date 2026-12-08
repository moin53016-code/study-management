import { describe, expect, it } from "vitest";
import { snapshotBelongsToAccount } from "@/lib/auth/snapshot-owner";
import type { BootstrapSnapshot } from "@/features/sync/sync-engine";

describe("Offline snapshot account isolation", () => {
  function snapshot() {
    return { profile: { authUserId: "user-a" }, semesters: [{ userId: "user-a" }],
      activeSemesterBundle: { semester: { userId: "user-a" }, subjects: [], versions: [], slots: [], holidays: [], occurrences: [], attendanceRecords: [] } } as unknown as BootstrapSnapshot;
  }
  it("accepts the current account only", () => {
    expect(snapshotBelongsToAccount(snapshot(), "user-a")).toBe(true);
    expect(snapshotBelongsToAccount(snapshot(), "user-b")).toBe(false);
  });
  it("rejects a foreign semester or child record", () => {
    const foreignSemester = snapshot(); foreignSemester.semesters[0].userId = "user-b";
    expect(snapshotBelongsToAccount(foreignSemester, "user-a")).toBe(false);
    const foreignBundle = snapshot(); foreignBundle.activeSemesterBundle!.semester.userId = "user-b";
    expect(snapshotBelongsToAccount(foreignBundle, "user-a")).toBe(false);
  });
});
