import {
  describe,
  expect,
  it,
} from "vitest";

import {
  createTestPgDb,
} from "../helpers/pglite-db";

import {
  createSemester,
  ensureProfile,
  getSemesterOwned,
  listSemesters,
} from "@/lib/db/repositories";

import {
  applyBackupRestore,
  exportUserBackup,
  previewBackupRestore,
} from "@/lib/backup/service";

describe("Neon identity integration", () => {
  it(
    "supports opaque user IDs and prevents cross-account ownership violations",
    async () => {
      const { db, close } =
        await createTestPgDb();

      try {
        const accountA = "neon-user-alpha";
        const accountB = "neon-user-beta";

        const profile = await ensureProfile(
          db,
          {
            authUserId: accountA,
            email: "alpha@example.com",
            displayName: "Alpha",
            initialOnboardingStep: "profile",
          }
        );

        expect(profile.authUserId).toBe(
          accountA
        );

        await ensureProfile(db, {
          authUserId: accountB,
          email: "beta@example.com",
          displayName: "Beta",
        });

        const semester = await createSemester(
          db,
          accountA,
          {
            name: "Test Semester",
            startDate: "2026-12-01",
            timezone: "UTC",
            weeklyOffDays: [0],
            targetPercent: 75,
          }
        );

        await expect(
          getSemesterOwned(
            db,
            accountB,
            semester.id
          )
        ).rejects.toBeTruthy();

        const backup = await exportUserBackup(
          db,
          accountA
        );

        expect(backup.ownerAuthUserId).toBe(
          accountA
        );

        const preview =
          await previewBackupRestore(
            db,
            accountA,
            backup
          );

        expect(
          preview.ownershipMatches
        ).toBe(true);

        await expect(
          applyBackupRestore(
            db,
            accountB,
            backup,
            {
              mode: "merge",
              confirmCrossAccount: true,
            }
          )
        ).rejects.toMatchObject({
          code: "BACKUP_ENTITY_OWNERSHIP_MISMATCH",
        });

        expect(
          await listSemesters(db, accountB)
        ).toHaveLength(0);

        expect(
          await listSemesters(db, accountA)
        ).toHaveLength(1);
      } finally {
        await close();
      }
    }
  );
});