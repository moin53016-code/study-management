"use client";

import * as React from "react";
import { Download, Lock, Upload } from "lucide-react";

import { useAppData } from "@/components/providers/AppDataProvider";
import { useTheme } from "@/components/providers/ThemeProvider";

import {
  AttendanceTargetEditor,
  useAttendanceTargetDraft,
} from "@/components/domain/AttendanceAnalytics";

import {
  decryptBackupEnvelope,
  encryptBackupJson,
  isEncryptedBackupEnvelope,
} from "@/features/reports/crypto-backup";

import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FieldLabel,
  Input,
  SelectInput,
} from "@/components/ui/primitives";

export default function SettingsPage() {
  const {
    authEmail,
    profile,
    isOnline,
    syncNow,
    accountFetch,
  } = useAppData();

  const { theme, setTheme } = useTheme();

  // Profile form

  const [displayName, setDisplayName] =
    React.useState(profile?.displayName ?? "");

  const [college, setCollege] =
    React.useState(profile?.college ?? "");

  const [course, setCourse] =
    React.useState(profile?.course ?? "");

  const [batchSection, setBatchSection] =
    React.useState(profile?.batchSection ?? "");

  const [timezone, setTimezone] =
    React.useState(profile?.timezone ?? "UTC");

  const [timeFormat, setTimeFormat] =
    React.useState<"12h" | "24h">(
      profile?.timeFormat ?? "12h"
    );

  // Attendance target

  const targetDraft = useAttendanceTargetDraft();

  // Backup / Restore

  const [encryptPassword, setEncryptPassword] =
    React.useState("");

  const [restoreRawJson, setRestoreRawJson] =
    React.useState<unknown>(null);

  const [restoreNeedsPassword, setRestoreNeedsPassword] =
    React.useState(false);

  const [restoreDecryptPassword, setRestoreDecryptPassword] =
    React.useState("");

  const [restorePreview, setRestorePreview] =
    React.useState<{
      schemaVersion: number;
      exportedAt: string;
      ownershipMatches: boolean;
      ownerEmail: string | null;
      counts: Record<string, number>;
      overlappingSemesters: number;
    } | null>(null);

  const [restoreMode, setRestoreMode] =
    React.useState<"merge" | "replace">("merge");

  const [confirmCrossAccount, setConfirmCrossAccount] =
    React.useState(false);

  const [error, setError] =
    React.useState<string | null>(null);

  const [info, setInfo] =
    React.useState<string | null>(null);

  const [busy, setBusy] =
    React.useState(false);

  // Save profile and display preferences.
  // Attendance target is saved separately.

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();

    setError(null);
    setInfo(null);
    setBusy(true);

    try {
      const res = await accountFetch("/api/profile", {
        method: "PATCH",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          displayName,
          college,
          course,
          batchSection: batchSection.trim() || null,
          timezone,
          timeFormat,
          theme,
        }),
      });

      const json = await res.json();

      if (!res.ok) {
        throw new Error(
          json.error ?? "Failed to update settings"
        );
      }

      await syncNow({ fresh: true });

      setInfo(
        "Profile and display preferences saved."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to save settings"
      );
    } finally {
      setBusy(false);
    }
  }

  // Export backup

  async function downloadBackup(encrypted: boolean) {
    setError(null);
    setInfo(null);

    if (encrypted && encryptPassword.length < 8) {
      setError(
        "Enter an encryption password of at least 8 characters. It is never stored on our servers."
      );

      return;
    }

    setBusy(true);

    try {
      const res = await accountFetch(
        "/api/backup/export",
        {
          cache: "no-store",
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data.error ?? "Backup export failed"
        );
      }

      const output = encrypted
        ? await encryptBackupJson(
            data,
            encryptPassword
          )
        : data;

      const blob = new Blob(
        [JSON.stringify(output, null, 2)],
        {
          type: "application/json",
        }
      );

      const url = URL.createObjectURL(blob);

      const a = document.createElement("a");

      a.href = url;

      const stamp = new Date()
        .toISOString()
        .slice(0, 10);

      a.download = encrypted
        ? `study-management-backup-encrypted-${stamp}.smbackup.json`
        : `study-management-backup-unencrypted-${stamp}.json`;

      a.click();

      URL.revokeObjectURL(url);

      if (encrypted) {
        setEncryptPassword("");
      }

      setInfo(
        encrypted
          ? "Encrypted AES-256-GCM backup downloaded."
          : "Unencrypted JSON backup downloaded."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Backup export failed"
      );
    } finally {
      setBusy(false);
    }
  }

  // Preview backup before restoring

  async function runRestorePreview(payload: unknown) {
    setError(null);

    const res = await accountFetch(
      "/api/backup/restore",
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          action: "preview",
          payload,
        }),
      }
    );

    const json = await res.json();

    if (!res.ok) {
      throw new Error(
        json.error ?? "Backup validation failed"
      );
    }

    setRestorePreview(json.preview);
  }

  // Select backup file

  async function handleFileSelect(file: File) {
    setError(null);
    setInfo(null);
    setRestorePreview(null);
    setRestoreNeedsPassword(false);
    setConfirmCrossAccount(false);

    try {
      const text = await file.text();

      const parsed = JSON.parse(text);

      if (isEncryptedBackupEnvelope(parsed)) {
        setRestoreRawJson(parsed);
        setRestoreNeedsPassword(true);
      } else {
        setRestoreRawJson(parsed);

        await runRestorePreview(parsed);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not read backup JSON file"
      );
    }
  }

  // Decrypt encrypted backup

  async function handleDecryptAndPreview() {
    if (
      !restoreRawJson ||
      !isEncryptedBackupEnvelope(restoreRawJson)
    ) {
      return;
    }

    setError(null);
    setBusy(true);

    try {
      const decrypted =
        await decryptBackupEnvelope(
          restoreRawJson,
          restoreDecryptPassword
        );

      setRestoreRawJson(decrypted);
      setRestoreNeedsPassword(false);
      setRestoreDecryptPassword("");

      await runRestorePreview(decrypted);
    } catch {
      setError(
        "Incorrect backup password or corrupted encrypted file."
      );
    } finally {
      setBusy(false);
    }
  }

  // Apply backup restore

  async function applyRestore() {
    if (!restoreRawJson) return;

    setError(null);
    setBusy(true);

    try {
      const res = await accountFetch(
        "/api/backup/restore",
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            action: "apply",
            mode: restoreMode,
            confirmCrossAccount,
            payload: restoreRawJson,
          }),
        }
      );

      const json = await res.json();

      if (!res.ok) {
        throw new Error(
          json.error ?? "Restore failed"
        );
      }

      await syncNow({ fresh: true });

      setRestorePreview(null);
      setRestoreRawJson(null);

      setInfo(
        `Restore complete: ${json.restoredSemesters} semester(s) and ${json.restoredAttendance} attendance record(s) imported.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Restore failed"
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">

      {/* Page Header */}

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Profile &amp; Settings
        </h1>

        <p className="text-sm text-slate-500 dark:text-slate-400">
          Signed in as {authEmail}
        </p>
      </div>

      {/* Status Messages */}

      {error && (
        <Alert variant="error">
          {error}
        </Alert>
      )}

      {info && (
        <Alert variant="success">
          {info}
        </Alert>
      )}

      {/* Profile & Display Preferences */}

      <Card>
        <CardHeader>
          <CardTitle>
            Student Profile &amp; Appearance
          </CardTitle>
        </CardHeader>

        <CardContent>
          <form
            onSubmit={saveProfile}
            className="space-y-4"
          >

            {/* Student Information */}

            <div className="grid gap-4 sm:grid-cols-2">

              <div>
                <FieldLabel htmlFor="set-name">
                  Display name
                </FieldLabel>

                <Input
                  id="set-name"
                  required
                  value={displayName}
                  onChange={(e) =>
                    setDisplayName(e.target.value)
                  }
                />
              </div>

              <div>
                <FieldLabel htmlFor="set-batch">
                  Batch / Section (optional)
                </FieldLabel>

                <Input
                  id="set-batch"
                  value={batchSection}
                  onChange={(e) =>
                    setBatchSection(e.target.value)
                  }
                />
              </div>

              <div>
                <FieldLabel htmlFor="set-college">
                  College
                </FieldLabel>

                <Input
                  id="set-college"
                  required
                  value={college}
                  onChange={(e) =>
                    setCollege(e.target.value)
                  }
                />
              </div>

              <div>
                <FieldLabel htmlFor="set-course">
                  Course
                </FieldLabel>

                <Input
                  id="set-course"
                  required
                  value={course}
                  onChange={(e) =>
                    setCourse(e.target.value)
                  }
                />
              </div>

            </div>

            {/* Appearance and Time Preferences */}

            <div className="grid gap-4 sm:grid-cols-4">

              <div className="sm:col-span-2">
                <FieldLabel htmlFor="set-tz">
                  Default Timezone
                </FieldLabel>

                <Input
                  id="set-tz"
                  required
                  value={timezone}
                  onChange={(e) =>
                    setTimezone(e.target.value)
                  }
                />
              </div>

              <div>
                <FieldLabel htmlFor="set-tf">
                  Time format
                </FieldLabel>

                <SelectInput
                  id="set-tf"
                  value={timeFormat}
                  onChange={(e) =>
                    setTimeFormat(
                      e.target.value as "12h" | "24h"
                    )
                  }
                >
                  <option value="12h">
                    12-hour (10:00 AM)
                  </option>

                  <option value="24h">
                    24-hour (10:00)
                  </option>
                </SelectInput>
              </div>

              <div>
                <FieldLabel htmlFor="set-theme">
                  Theme
                </FieldLabel>

                <SelectInput
                  id="set-theme"
                  value={theme}
                  onChange={(e) =>
                    setTheme(
                      e.target.value as
                        | "system"
                        | "light"
                        | "dark"
                    )
                  }
                >
                  <option value="system">
                    System
                  </option>

                  <option value="light">
                    Light
                  </option>

                  <option value="dark">
                    Dark
                  </option>
                </SelectInput>
              </div>

            </div>

            {/* Save Profile */}

            <div className="flex justify-end pt-1">
              <Button
                type="submit"
                disabled={busy || !isOnline}
              >
                Save Preferences
              </Button>
            </div>

          </form>
        </CardContent>
      </Card>

      {/* Global Attendance Target */}

      <AttendanceTargetEditor
        draft={targetDraft}
      />

      {/* Backups & Restore */}

      <div className="grid gap-5 lg:grid-cols-2">

        {/* Export Backup */}

        <Card>
          <CardHeader>
            <CardTitle>
              Export Backup
            </CardTitle>

            <CardDescription>
              Download a versioned backup of all semesters,
              timetables, holidays, and attendance records.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">

            <Button
              variant="outline"
              disabled={busy || !isOnline}
              onClick={() =>
                void downloadBackup(false)
              }
            >
              <Download className="h-4 w-4" />

              Download Unencrypted JSON Backup
            </Button>

            <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">

              <FieldLabel htmlFor="enc-pw">
                Or protect with AES-256-GCM encryption
                (password is never stored)
              </FieldLabel>

              <div className="flex gap-2">

                <Input
                  id="enc-pw"
                  type="password"
                  value={encryptPassword}
                  onChange={(e) =>
                    setEncryptPassword(e.target.value)
                  }
                  placeholder="Min 8 characters"
                />

                <Button
                  disabled={busy || !isOnline}
                  onClick={() =>
                    void downloadBackup(true)
                  }
                >
                  <Lock className="h-4 w-4" />

                  Encrypted Export
                </Button>

              </div>
            </div>

          </CardContent>
        </Card>

        {/* Restore Backup */}

        <Card>
          <CardHeader>
            <CardTitle>
              Restore from Backup
            </CardTitle>

            <CardDescription>
              Preview contents, verify schema and ownership,
              and choose Merge or Replace.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-3.5">

            <div>
              <FieldLabel htmlFor="restore-file">
                Select backup file (.json or .smbackup.json)
              </FieldLabel>

              <Input
                id="restore-file"
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const f = e.target.files?.[0];

                  if (f) {
                    void handleFileSelect(f);
                  }
                }}
              />
            </div>

            {/* Encrypted Backup Password */}

            {restoreNeedsPassword && (
              <div className="space-y-2 rounded-lg border border-indigo-200 p-3 dark:border-indigo-900">

                <FieldLabel htmlFor="dec-pw">
                  Enter password to decrypt backup
                </FieldLabel>

                <div className="flex gap-2">

                  <Input
                    id="dec-pw"
                    type="password"
                    value={restoreDecryptPassword}
                    onChange={(e) =>
                      setRestoreDecryptPassword(
                        e.target.value
                      )
                    }
                  />

                  <Button
                    disabled={busy}
                    onClick={() =>
                      void handleDecryptAndPreview()
                    }
                  >
                    Decrypt &amp; Preview
                  </Button>

                </div>
              </div>
            )}

            {/* Backup Preview */}

            {restorePreview && (
              <div className="space-y-3 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">

                <p className="text-sm font-semibold">
                  Restore Preview
                </p>

                <p className="text-slate-500">
                  Schema v{restorePreview.schemaVersion}
                  {" · Exported "}
                  {new Date(
                    restorePreview.exportedAt
                  ).toLocaleString()}
                </p>

                <p>
                  Semesters:{" "}
                  <strong>
                    {restorePreview.counts.semesters}
                  </strong>

                  {" · Classes: "}

                  <strong>
                    {restorePreview.counts.occurrences}
                  </strong>

                  {" · Attendance records: "}

                  <strong>
                    {restorePreview.counts.attendanceRecords}
                  </strong>
                </p>

                {/* Account Ownership Warning */}

                {!restorePreview.ownershipMatches && (
                  <Alert variant="warning">

                    <p className="mb-1.5">
                      This backup was exported from another
                      account (
                      {restorePreview.ownerEmail ||
                        "different user ID"}
                      ).
                    </p>

                    <label className="flex cursor-pointer items-center gap-2 font-medium">

                      <input
                        type="checkbox"
                        checked={confirmCrossAccount}
                        onChange={(e) =>
                          setConfirmCrossAccount(
                            e.target.checked
                          )
                        }
                      />

                      <span>
                        Confirm importing into my current
                        account
                      </span>

                    </label>

                  </Alert>
                )}

                {/* Restore Mode */}

                <div>
                  <FieldLabel htmlFor="restore-mode">
                    Restore mode
                  </FieldLabel>

                  <SelectInput
                    id="restore-mode"
                    value={restoreMode}
                    onChange={(e) =>
                      setRestoreMode(
                        e.target.value as
                          | "merge"
                          | "replace"
                      )
                    }
                  >
                    <option value="merge">
                      Merge (skip duplicates, keep existing data)
                    </option>

                    <option value="replace">
                      Replace all current semesters and records
                    </option>
                  </SelectInput>
                </div>

                {/* Confirm Restore */}

                <Button
                  disabled={
                    busy ||
                    !isOnline ||
                    (
                      !restorePreview.ownershipMatches &&
                      !confirmCrossAccount
                    )
                  }
                  onClick={() =>
                    void applyRestore()
                  }
                >
                  <Upload className="h-4 w-4" />

                  Confirm &amp; Restore ({restoreMode})
                </Button>

              </div>
            )}

          </CardContent>
        </Card>

      </div>

      {/* Account Deletion */}

      <Card className="border-red-200 dark:border-red-900/60">
        <CardHeader>
          <CardTitle>
            Delete Account
          </CardTitle>

          <CardDescription>
            Account deletion is temporarily unavailable
            during the authentication migration.
            Your data remains intact.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <Button
            type="button"
            variant="danger"
            disabled
          >
            Delete My Account
          </Button>
        </CardContent>
      </Card>

    </div>
  );
}