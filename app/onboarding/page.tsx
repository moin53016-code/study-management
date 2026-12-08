"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useAppData } from "@/components/providers/AppDataProvider";
import { createSupabaseBrowserClient } from "@/lib/auth/supabase-browser";
import { formatAuthErrorMessage } from "@/lib/auth/errors";
import { getTodayDateString } from "@/lib/dates/timezone";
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
import { Plus, Trash2 } from "lucide-react";

const DAYS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

const COLORS = [
  "#4f46e5",
  "#0284c7",
  "#059669",
  "#d97706",
  "#db2777",
  "#7c3aed",
];

export default function OnboardingPage() {
  const router = useRouter();
  const { userId, loading, profile, activeSemester, syncNow, signOutSafely } =
    useAppData();
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  // Step 1: Password (email signup only)
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");

  // Step 2: Profile
  const [displayName, setDisplayName] = React.useState("");
  const [college, setCollege] = React.useState("");
  const [course, setCourse] = React.useState("");
  const [batchSection, setBatchSection] = React.useState("");
  const [timezone, setTimezone] = React.useState("Asia/Kolkata");

  // Step 3: Semester
  const [semName, setSemName] = React.useState("Fall / Winter Semester");
  const [semStartDate, setSemStartDate] = React.useState(() =>
    getTodayDateString("UTC")
  );
  const [targetPercent, setTargetPercent] = React.useState(75);
  const [weeklyOffDays, setWeeklyOffDays] = React.useState<number[]>([0]);

  // Step 4: Quick Timetable
  const [effectiveFrom, setEffectiveFrom] = React.useState("");
  const [slots, setSlots] = React.useState([
    {
      subjectName: "",
      dayOfWeek: 1,
      startTime: "09:00",
      endTime: "10:00",
      room: "",
      classType: "theory" as "theory" | "practical",
      batchSection: "",
      color: COLORS[0],
    },
  ]);

  React.useEffect(() => {
    if (!loading && !userId) {
      router.replace("/login");
    }
  }, [loading, userId, router]);

  React.useEffect(() => {
    const detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    setTimezone(profile?.timezone && profile.timezone !== "UTC" ? profile.timezone : detectedTz);
    setSemStartDate(getTodayDateString(detectedTz));
    if (profile) {
      setDisplayName(profile.displayName || "");
      setCollege(profile.college || "");
      setCourse(profile.course || "");
      setBatchSection(profile.batchSection || "");
      setTargetPercent(profile.defaultTargetPercent || 75);
      if (profile.onboardingStep === "completed") {
        router.replace("/today");
      }
    }
  }, [profile, router]);

  React.useEffect(() => {
    if (activeSemester) {
      setEffectiveFrom(activeSemester.startDate);
    }
  }, [activeSemester]);

  const step = profile?.onboardingStep ?? "profile";

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: pwErr } = await supabase.auth.updateUser({ password });
      if (pwErr) {
        setError(formatAuthErrorMessage(pwErr));
        return;
      }
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingStep: "profile" }),
      });
      if (!res.ok) throw new Error("Failed to advance onboarding step");
      await syncNow();
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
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
          defaultTargetPercent: targetPercent,
          onboardingStep: activeSemester ? "timetable" : "semester",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save profile");
      await syncNow();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile");
    } finally {
      setBusy(false);
    }
  }

  async function submitSemester(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/semesters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: semName,
          startDate: semStartDate,
          timezone,
          weeklyOffDays,
          targetPercent: Number(targetPercent),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create semester");
      setEffectiveFrom(semStartDate);
      await syncNow();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create semester");
    } finally {
      setBusy(false);
    }
  }

  async function submitTimetable(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSemester) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/timetable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          semesterId: activeSemester.id,
          effectiveFrom: effectiveFrom || activeSemester.startDate,
          slots: slots.map((s) => ({
            ...s,
            room: s.room.trim() || null,
            batchSection: s.batchSection.trim() || null,
          })),
          confirmHistoricalReconciliation: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save timetable");
      await syncNow();
      router.replace("/today");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save timetable");
    } finally {
      setBusy(false);
    }
  }

  async function skipTimetableForLater() {
    setBusy(true);
    try {
      await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingStep: "completed" }),
      });
      await syncNow();
      router.replace("/today");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !userId) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Loading onboarding...
      </div>
    );
  }

  const stepsOrder = ["password", "profile", "semester", "timetable"];
  const stepIndex = Math.max(0, stepsOrder.indexOf(step));

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold">Set up Study Management</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Step {stepIndex + 1} of 4 —{" "}
              {step === "password"
                ? "Set password"
                : step === "profile"
                ? "Student profile"
                : step === "semester"
                ? "First semester"
                : "Weekly timetable"}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => void signOutSafely()}>
            Sign out
          </Button>
        </div>

        <div className="grid grid-cols-4 gap-2" aria-label="Onboarding progress">
          {stepsOrder.map((s, idx) => (
            <div
              key={s}
              className={`h-1.5 rounded-full ${
                idx <= stepIndex
                  ? "bg-indigo-600 dark:bg-indigo-500"
                  : "bg-slate-200 dark:bg-slate-800"
              }`}
            />
          ))}
        </div>

        {error && <Alert variant="error">{error}</Alert>}

        {step === "password" && (
          <Card>
            <CardHeader>
              <CardTitle>Create your password</CardTitle>
              <CardDescription>
                Your email is verified. Set a strong password so you can sign in
                anytime.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitPassword} className="space-y-4">
                <div>
                  <FieldLabel htmlFor="onb-pw">Password</FieldLabel>
                  <Input
                    id="onb-pw"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="onb-pw2">Confirm password</FieldLabel>
                  <Input
                    id="onb-pw2"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>
                <Button type="submit" disabled={busy}>
                  {busy ? "Saving..." : "Save Password & Continue"}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {step === "profile" && (
          <Card>
            <CardHeader>
              <CardTitle>Your student profile</CardTitle>
              <CardDescription>
                Used on attendance reports and timezone-accurate class
                reminders.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitProfile} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="onb-name">Display name</FieldLabel>
                    <Input
                      id="onb-name"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Aarav Sharma"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="onb-batch">
                      Batch / Section (optional)
                    </FieldLabel>
                    <Input
                      id="onb-batch"
                      value={batchSection}
                      onChange={(e) => setBatchSection(e.target.value)}
                      placeholder="CSE-A / Batch 2"
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="onb-college">College</FieldLabel>
                    <Input
                      id="onb-college"
                      required
                      value={college}
                      onChange={(e) => setCollege(e.target.value)}
                      placeholder="National Institute of Technology"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="onb-course">Course / Program</FieldLabel>
                    <Input
                      id="onb-course"
                      required
                      value={course}
                      onChange={(e) => setCourse(e.target.value)}
                      placeholder="B.Tech Computer Science"
                    />
                  </div>
                </div>
                <div>
                  <FieldLabel htmlFor="onb-tz">
                    Institution / Semester Timezone
                  </FieldLabel>
                  <Input
                    id="onb-tz"
                    required
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    placeholder="Asia/Kolkata"
                  />
                </div>
                <Button type="submit" disabled={busy}>
                  {busy ? "Saving..." : "Continue to Semester"}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {step === "semester" && (
          <Card>
            <CardHeader>
              <CardTitle>Start your active semester</CardTitle>
              <CardDescription>
                Semesters stay active until you manually select End Semester.
                You can choose a start date in the past to backfill attendance.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitSemester} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="onb-sem-name">Semester name</FieldLabel>
                    <Input
                      id="onb-sem-name"
                      required
                      value={semName}
                      onChange={(e) => setSemName(e.target.value)}
                      placeholder="Semester 5"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="onb-sem-start">
                      Semester start date
                    </FieldLabel>
                    <Input
                      id="onb-sem-start"
                      type="date"
                      required
                      value={semStartDate}
                      onChange={(e) => setSemStartDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="onb-target">
                      Target attendance (%)
                    </FieldLabel>
                    <Input
                      id="onb-target"
                      type="number"
                      min={1}
                      max={100}
                      required
                      value={targetPercent}
                      onChange={(e) => setTargetPercent(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="onb-sem-tz">Timezone</FieldLabel>
                    <Input
                      id="onb-sem-tz"
                      required
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <FieldLabel>Weekly off days (default: Sunday)</FieldLabel>
                  <div className="flex flex-wrap gap-2">
                    {DAYS.map((d) => {
                      const active = weeklyOffDays.includes(d.value);
                      return (
                        <button
                          key={d.value}
                          type="button"
                          onClick={() =>
                            setWeeklyOffDays((prev) =>
                              active
                                ? prev.filter((x) => x !== d.value)
                                : [...prev, d.value]
                            )
                          }
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                              : "border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Button type="submit" disabled={busy}>
                  {busy ? "Creating semester..." : "Create Semester & Continue"}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {step === "timetable" && (
          <Card>
            <CardHeader>
              <CardTitle>Add your weekly timetable</CardTitle>
              <CardDescription>
                Add a few classes now, or skip and set up your timetable later
                from the dashboard.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitTimetable} className="space-y-4">
                <div>
                  <FieldLabel htmlFor="onb-eff">
                    From which date does this timetable apply?
                  </FieldLabel>
                  <Input
                    id="onb-eff"
                    type="date"
                    required
                    min={activeSemester?.startDate}
                    value={effectiveFrom}
                    onChange={(e) => setEffectiveFrom(e.target.value)}
                  />
                </div>

                <div className="space-y-3">
                  {slots.map((slot, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 p-3 space-y-3 dark:border-slate-800"
                    >
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <FieldLabel>Subject / class name</FieldLabel>
                          <Input
                            required
                            value={slot.subjectName}
                            onChange={(e) =>
                              setSlots((prev) =>
                                prev.map((s, i) =>
                                  i === idx
                                    ? { ...s, subjectName: e.target.value }
                                    : s
                                )
                              )
                            }
                            placeholder="DBMS"
                          />
                        </div>
                        <div>
                          <FieldLabel>Day of week</FieldLabel>
                          <SelectInput
                            value={slot.dayOfWeek}
                            onChange={(e) =>
                              setSlots((prev) =>
                                prev.map((s, i) =>
                                  i === idx
                                    ? {
                                        ...s,
                                        dayOfWeek: Number(e.target.value),
                                      }
                                    : s
                                )
                              )
                            }
                          >
                            {DAYS.map((d) => (
                              <option key={d.value} value={d.value}>
                                {d.label}
                              </option>
                            ))}
                          </SelectInput>
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-4">
                        <div>
                          <FieldLabel>Start</FieldLabel>
                          <Input
                            type="time"
                            required
                            value={slot.startTime}
                            onChange={(e) =>
                              setSlots((prev) =>
                                prev.map((s, i) =>
                                  i === idx
                                    ? { ...s, startTime: e.target.value }
                                    : s
                                )
                              )
                            }
                          />
                        </div>
                        <div>
                          <FieldLabel>End</FieldLabel>
                          <Input
                            type="time"
                            required
                            value={slot.endTime}
                            onChange={(e) =>
                              setSlots((prev) =>
                                prev.map((s, i) =>
                                  i === idx
                                    ? { ...s, endTime: e.target.value }
                                    : s
                                )
                              )
                            }
                          />
                        </div>
                        <div>
                          <FieldLabel>Room (optional)</FieldLabel>
                          <Input
                            value={slot.room}
                            onChange={(e) =>
                              setSlots((prev) =>
                                prev.map((s, i) =>
                                  i === idx ? { ...s, room: e.target.value } : s
                                )
                              )
                            }
                            placeholder="Room 204"
                          />
                        </div>
                        <div className="flex items-end gap-2">
                          <div className="flex-1">
                            <FieldLabel>Type</FieldLabel>
                            <SelectInput
                              value={slot.classType}
                              onChange={(e) =>
                                setSlots((prev) =>
                                  prev.map((s, i) =>
                                    i === idx
                                      ? {
                                          ...s,
                                          classType: e.target.value as
                                            | "theory"
                                            | "practical",
                                        }
                                      : s
                                  )
                                )
                              }
                            >
                              <option value="theory">Theory</option>
                              <option value="practical">Practical</option>
                            </SelectInput>
                          </div>
                          {slots.length > 1 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label="Remove slot"
                              onClick={() =>
                                setSlots((prev) =>
                                  prev.filter((_, i) => i !== idx)
                                )
                              }
                            >
                              <Trash2 className="h-4 w-4 text-red-500" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setSlots((prev) => [
                        ...prev,
                        {
                          subjectName: "",
                          dayOfWeek: 1,
                          startTime: "10:00",
                          endTime: "11:00",
                          room: "",
                          classType: "theory",
                          batchSection: "",
                          color: COLORS[prev.length % COLORS.length],
                        },
                      ])
                    }
                  >
                    <Plus className="h-4 w-4" />
                    Add another class
                  </Button>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      onClick={() => void skipTimetableForLater()}
                      disabled={busy}
                    >
                      Set up later
                    </Button>
                    <Button type="submit" disabled={busy}>
                      {busy ? "Saving..." : "Save & Open Dashboard"}
                    </Button>
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
