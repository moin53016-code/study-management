"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Lock, Trash2, Upload } from "lucide-react";
import { useAppData } from "@/components/providers/AppDataProvider";
import { useTheme } from "@/components/providers/ThemeProvider";
import { createSupabaseBrowserClient } from "@/lib/auth/supabase-browser";
import { clearUserOfflineDb } from "@/lib/offline/db";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

export default function SettingsPage() {
  const router = useRouter();
  const { userId, authEmail, profile, isOnline, syncNow } = useAppData();
  const { theme, setTheme } = useTheme();

  // Profile form
  const [displayName, setDisplayName] = React.useState("");
  const [college, setCollege] = React.useState("");
  const [course, setCourse] = React.useState("");
  const [batchSection, setBatchSection] = React.useState("");
  const [timezone, setTimezone] = React.useState("UTC");
  const [timeFormat, setTimeFormat] = React.useState<"12h" | "24h">("12h");
  const [defaultTarget, setDefaultTarget] = React.useState(75);

  // Backup / Restore
  const [encryptPassword, setEncryptPassword] = React.useState("");
  const [restoreRawJson, setRestoreRawJson] = React.useState<unknown>(null);
  const [restoreNeedsPassword, setRestoreNeedsPassword] = React.useState(false);
  const [restoreDecryptPassword, setRestoreDecryptPassword] =
    React.useState("");
  const [restorePreview, setRestorePreview] = React.useState<{
    schemaVersion: number;
    exportedAt: string;
    ownershipMatches: boolean;
    ownerEmail: string | null;
    counts: Record<string, number>;
    overlappingSemesters: number;
  } | null>(null);
  const [restoreMode, setRestoreMode] = React.useState<"merge" | "replace">(
    "merge"
  );
  const [confirmCrossAccount, setConfirmCrossAccount] = React.useState(false);

  // Account deletion
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleteTyped, setDeleteTyped] = React.useState("");

  const [error, setError] = React.useState<string | null>(null);
  const [info, setInfo] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setCollege(profile.college);
      setCourse(profile.course);
      setBatchSection(profile.batchSection ?? "");
      setTimezone(profile.timezone);
      setTimeFormat(profile.timeFormat);
      setDefaultTarget(profile.defaultTargetPercent);
    }
  }, [profile]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName,
          college,
          course,
          batchSection: batchSection.trim() || null,
          timezone,
          timeFormat,
          theme,
          defaultTargetPercent: Number(defaultTarget),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to update settings");
      await syncNow();
      setInfo("Profile and display preferences saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setBusy(false);
    }
  }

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
      const res = await fetch("/api/backup/export", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Backup export failed");

      const output = encrypted
        ? await encryptBackupJson(data, encryptPassword)
        : data;
      const blob = new Blob([JSON.stringify(output, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const stamp = new Date().toISOString().slice(0, 10);
      a.download = encrypted
        ? `study-management-backup-encrypted-${stamp}.smbackup.json`
        : `study-management-backup-unencrypted-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      if (encrypted) setEncryptPassword("");
      setInfo(
        encrypted
          ? "Encrypted AES-256-GCM backup downloaded."
          : "Unencrypted JSON backup downloaded."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Backup export failed");
    } finally {
      setBusy(false);
    }
  }

  async function runRestorePreview(payload: unknown) {
    setError(null);
    const res = await fetch("/api/backup/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview", payload }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error ?? "Backup validation failed");
    }
    setRestorePreview(json.preview);
  }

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
        err instanceof Error ? err.message : "Could not read backup JSON file"
      );
    }
  }

  async function handleDecryptAndPreview() {
    if (!restoreRawJson || !isEncryptedBackupEnvelope(restoreRawJson)) return;
    setError(null);
    setBusy(true);
    try {
      const decrypted = await decryptBackupEnvelope(
        restoreRawJson,
        restoreDecryptPassword
      );
      setRestoreRawJson(decrypted);
      setRestoreNeedsPassword(false);
      setRestoreDecryptPassword("");
      await runRestorePreview(decrypted);
    } catch {
      setError("Incorrect backup password or corrupted encrypted file.");
    } finally {
      setBusy(false);
    }
  }

  async function applyRestore() {
    if (!restoreRawJson) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/backup/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply",
          mode: restoreMode,
          confirmCrossAccount,
          payload: restoreRawJson,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Restore failed");
      await syncNow();
      setRestorePreview(null);
      setRestoreRawJson(null);
      setInfo(
        `Restore complete: ${json.restoredSemesters} semester(s) and ${json.restoredAttendance} attendance record(s) imported.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Restore failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount() {
    if (deleteTyped !== "DELETE") return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationText: "DELETE" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Account deletion failed.");
        return;
      }
      if (userId) {
        await clearUserOfflineDb(userId);
      }
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
      router.replace("/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Account deletion failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Profile &amp; Settings
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Signed in as {authEmail}
        </p>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {info && <Alert variant="success">{info}</Alert>}

      {/* Profile & Display Preferences */}
      <Card>
        <CardHeader>
          <CardTitle>Student Profile &amp; Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveProfile} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="set-name">Display name</FieldLabel>
                <Input
                  id="set-name"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="set-batch">
                  Batch / Section (optional)
                </FieldLabel>
                <Input
                  id="set-batch"
                  value={batchSection}
                  onChange={(e) => setBatchSection(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="set-college">College</FieldLabel>
                <Input
                  id="set-college"
                  required
                  value={college}
                  onChange={(e) => setCollege(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="set-course">Course</FieldLabel>
                <Input
                  id="set-course"
                  required
                  value={course}
                  onChange={(e) => setCourse(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="set-tz">Default Timezone</FieldLabel>
                <Input
                  id="set-tz"
                  required
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="set-tf">Time format</FieldLabel>
                <SelectInput
                  id="set-tf"
                  value={timeFormat}
                  onChange={(e) =>
                    setTimeFormat(e.target.value as "12h" | "24h")
                  }
                >
                  <option value="12h">12-hour (10:00 AM)</option>
                  <option value="24h">24-hour (10:00)</option>
                </SelectInput>
              </div>
              <div>
                <FieldLabel htmlFor="set-theme">Theme</FieldLabel>
                <SelectInput
                  id="set-theme"
                  value={theme}
                  onChange={(e) =>
                    setTheme(e.target.value as "system" | "light" | "dark")
                  }
                >
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </SelectInput>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <div className="w-36">
                <FieldLabel htmlFor="set-target">Default target (%)</FieldLabel>
                <Input
                  id="set-target"
                  type="number"
                  min={1}
                  max={100}
                  value={defaultTarget}
                  onChange={(e) => setDefaultTarget(Number(e.target.value))}
                />
              </div>
              <Button type="submit" disabled={busy || !isOnline}>
                Save Preferences
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Backups & Restore */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Export Backup</CardTitle>
            <CardDescription>
              Download a versioned backup of all semesters, timetables,
              holidays, and attendance records.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button
              variant="outline"
              disabled={busy || !isOnline}
              onClick={() => void downloadBackup(false)}
            >
              <Download className="h-4 w-4" />
              Download Unencrypted JSON Backup
            </Button>

            <div className="border-t border-slate-200 pt-4 space-y-3 dark:border-slate-800">
              <FieldLabel htmlFor="enc-pw">
                Or protect with AES-256-GCM encryption (password is never
                stored)
              </FieldLabel>
              <div className="flex gap-2">
                <Input
                  id="enc-pw"
                  type="password"
                  value={encryptPassword}
                  onChange={(e) => setEncryptPassword(e.target.value)}
                  placeholder="Min 8 characters"
                />
                <Button
                  disabled={busy || !isOnline}
                  onClick={() => void downloadBackup(true)}
                >
                  <Lock className="h-4 w-4" />
                  Encrypted Export
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Restore from Backup</CardTitle>
            <CardDescription>
              Preview contents, verify schema and ownership, and choose Merge or
              Replace.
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
                  if (f) void handleFileSelect(f);
                }}
              />
            </div>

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
                    onChange={(e) => setRestoreDecryptPassword(e.target.value)}
                  />
                  <Button
                    disabled={busy}
                    onClick={() => void handleDecryptAndPreview()}
                  >
                    Decrypt &amp; Preview
                  </Button>
                </div>
              </div>
            )}

            {restorePreview && (
              <div className="rounded-lg border border-slate-200 p-3 space-y-3 text-xs dark:border-slate-800">
                <p className="font-semibold text-sm">Restore Preview</p>
                <p className="text-slate-500">
                  Schema v{restorePreview.schemaVersion} · Exported{" "}
                  {new Date(restorePreview.exportedAt).toLocaleString()}
                </p>
                <p>
                  Semesters: <strong>{restorePreview.counts.semesters}</strong>{" "}
                  · Classes:{" "}
                  <strong>{restorePreview.counts.occurrences}</strong> ·
                  Attendance records:{" "}
                  <strong>{restorePreview.counts.attendanceRecords}</strong>
                </p>

                {!restorePreview.ownershipMatches && (
                  <Alert variant="warning">
                    <p className="mb-1.5">
                      This backup was exported from another account (
                      {restorePreview.ownerEmail || "different user ID"}).
                    </p>
                    <label className="flex items-center gap-2 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmCrossAccount}
                        onChange={(e) =>
                          setConfirmCrossAccount(e.target.checked)
                        }
                      />
                      <span>Confirm importing into my current account</span>
                    </label>
                  </Alert>
                )}

                <div>
                  <FieldLabel htmlFor="restore-mode">Restore mode</FieldLabel>
                  <SelectInput
                    id="restore-mode"
                    value={restoreMode}
                    onChange={(e) =>
                      setRestoreMode(e.target.value as "merge" | "replace")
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

                <Button
                  disabled={
                    busy ||
                    !isOnline ||
                    (!restorePreview.ownershipMatches && !confirmCrossAccount)
                  }
                  onClick={() => void applyRestore()}
                >
                  <Upload className="h-4 w-4" />
                  Confirm &amp; Restore ({restoreMode})
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Danger Zone: Account Deletion */}
      <Card className="border-red-200 dark:border-red-900/60">
        <CardHeader>
          <CardTitle className="text-red-600 dark:text-red-400">
            Delete Account
          </CardTitle>
          <CardDescription>
            Permanently deletes your Study Management data from Neon, removes
            your Supabase login identity, and clears local offline storage.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant="danger"
            disabled={!isOnline}
            onClick={() => {
              setDeleteTyped("");
              setDeleteOpen(true);
            }}
          >
            <Trash2 className="h-4 w-4" />
            Delete My Account
          </Button>
        </CardContent>
      </Card>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogTitle>Confirm Permanent Account Deletion</DialogTitle>
          <DialogDescription>
            This cannot be undone. Export a backup first if you want to keep a
            copy of your attendance records. Type <strong>DELETE</strong> below
            to confirm.
          </DialogDescription>
          <div className="mt-4 space-y-3">
            <Input
              aria-label="Type DELETE to confirm"
              value={deleteTyped}
              onChange={(e) => setDeleteTyped(e.target.value)}
              placeholder="DELETE"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDeleteOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={deleteTyped !== "DELETE" || busy}
                onClick={() => void handleDeleteAccount()}
              >
                {busy ? "Deleting..." : "Permanently Delete"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
