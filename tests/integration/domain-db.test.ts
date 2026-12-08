import { describe, expect, it } from "vitest";
import { createTestPgDb } from "../helpers/pglite-db";
import { createSemester, ensureProfile, getSemesterOwned, listSemesters } from "@/lib/db/repositories";
import { applyBackupRestore, exportUserBackup, previewBackupRestore } from "@/lib/backup/service";

// Phase 2C's PGlite helper must apply all migrations, including the TEXT owner migration.
describe("Neon identity integration", () => {
  it("supports opaque IDs, isolates accounts, and rejects foreign backup UUID collisions", async () => {
    const { db, close } = await createTestPgDb();
    try {
      const a = "neon-user-alpha";
      const b = "neon-user-beta";
      const profile = await ensureProfile(db, { authUserId: a, email: "alpha@example.com", displayName: "Alpha", initialOnboardingStep: "profile" });
      expect(profile.authUserId).toBe(a);
      await ensureProfile(db, { authUserId: b, email: "beta@example.com" });
      const semester = await createSemester(db, a, { name: "Test semester", startDate: "2026-12-01", timezone: "UTC", weeklyOffDays: [0], targetPercent: 75 });
      await expect(getSemesterOwned(db, b, semester.id)).rejects.toBeTruthy();
      const backup = await exportUserBackup(db, a);
      expect(backup.ownerAuthUserId).toBe(a);
      expect((await previewBackupRestore(db, a, backup)).ownershipMatches).toBe(true);
      await expect(applyBackupRestore(db, b, backup, { mode: "merge", confirmCrossAccount: true })).rejects.toMatchObject({ code: "BACKUP_ENTITY_OWNERSHIP_MISMATCH" });
      expect(await listSemesters(db, b)).toHaveLength(0);
      expect(await listSemesters(db, a)).toHaveLength(1);
    } finally { await close(); }
  });
});
