"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAppData } from "@/components/providers/AppDataProvider";
import { AUTH_PREVIEW_ONLY } from "@/lib/auth/client";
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

interface TimetableSlot {
  subjectName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room: string;
  classType: "theory" | "practical";
  batchSection: string;
  color: string;
}

function createSlot(index: number): TimetableSlot {
  return {
    subjectName: "",
    dayOfWeek: 1,
    startTime: index === 0 ? "09:00" : "10:00",
    endTime: index === 0 ? "10:00" : "11:00",
    room: "",
    classType: "theory",
    batchSection: "",
    color: COLORS[index % COLORS.length],
  };
}

export default function OnboardingPage() {
  if (AUTH_PREVIEW_ONLY) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
        <div className="w-full max-w-md">
          <Card>
            <CardHeader>
              <CardTitle>
                Authentication migration
              </CardTitle>

              <CardDescription>
                Academic onboarding will be
                available after session integration
                is complete.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <Link
                href="/login"
                className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Back to authentication testing
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return <AcademicOnboarding />;
}

function AcademicOnboarding() {
  const router = useRouter();

  const {
    userId,
    loading,
    profile,
    activeSemester,
    syncNow,
    signOutSafely,
  } = useAppData();

  const [error, setError] =
    React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const requestInProgress = React.useRef(false);

  // Step 1: Student profile
  const [displayName, setDisplayName] =
    React.useState("");
  const [college, setCollege] =
    React.useState("");
  const [course, setCourse] =
    React.useState("");
  const [batchSection, setBatchSection] =
    React.useState("");
  const [timezone, setTimezone] =
    React.useState("Asia/Kolkata");

  // Step 2: Semester
  const [semName, setSemName] =
    React.useState("Fall / Winter Semester");

  const [semStartDate, setSemStartDate] =
    React.useState(() =>
      getTodayDateString("UTC")
    );

  const [targetPercent, setTargetPercent] =
    React.useState(75);

  const [weeklyOffDays, setWeeklyOffDays] =
    React.useState<number[]>([0]);

  // Step 3: Weekly timetable
  const [effectiveFrom, setEffectiveFrom] =
    React.useState("");

  const [slots, setSlots] =
    React.useState<TimetableSlot[]>([
      createSlot(0),
    ]);

  React.useEffect(() => {
    if (!loading && !userId) {
      router.replace("/login");
    }
  }, [loading, userId, router]);

  React.useEffect(() => {
    const detectedTimezone =
      Intl.DateTimeFormat()
        .resolvedOptions()
        .timeZone || "UTC";

    const selectedTimezone =
      profile?.timezone &&
      profile.timezone !== "UTC"
        ? profile.timezone
        : detectedTimezone;

    setTimezone(selectedTimezone);

    setSemStartDate(
      getTodayDateString(selectedTimezone)
    );

    if (profile) {
      setDisplayName(
        profile.displayName || ""
      );
      setCollege(profile.college || "");
      setCourse(profile.course || "");

      setBatchSection(
        profile.batchSection || ""
      );

      setTargetPercent(
        profile.defaultTargetPercent || 75
      );

      if (
        profile.onboardingStep === "completed"
      ) {
        router.replace("/today");
      }
    }
  }, [profile, router]);

  React.useEffect(() => {
    if (activeSemester) {
      setEffectiveFrom(
        activeSemester.startDate
      );
    }
  }, [activeSemester]);

  const savedStep =
    profile?.onboardingStep ?? "profile";

  // Legacy database compatibility.
  // Neon email/password signup already creates
  // the password before email verification.
  const step =
    savedStep === "password"
      ? "profile"
      : savedStep;

  function updateSlot(
    index: number,
    changes: Partial<TimetableSlot>
  ) {
    setSlots((previous) =>
      previous.map((slot, i) =>
        i === index
          ? { ...slot, ...changes }
          : slot
      )
    );
  }

  async function runOperation(
    action: () => Promise<void>
  ) {
    if (requestInProgress.current) return;

    requestInProgress.current = true;
    setBusy(true);
    setError(null);

    try {
      await action();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to complete this step."
      );
    } finally {
      requestInProgress.current = false;
      setBusy(false);
    }
  }

  async function apiRequest(
    url: string,
    method: string,
    body: unknown,
    fallbackError: string
  ) {
    const response = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    const result =
      await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        result?.error || fallbackError
      );
    }

    return result;
  }

  async function submitProfile(
    e: React.FormEvent
  ) {
    e.preventDefault();

    await runOperation(async () => {
      await apiRequest(
        "/api/profile",
        "PATCH",
        {
          displayName: displayName.trim(),
          college: college.trim(),
          course: course.trim(),
          batchSection:
            batchSection.trim() || null,
          timezone: timezone.trim(),
          defaultTargetPercent: targetPercent,
          onboardingStep: activeSemester
            ? "timetable"
            : "semester",
        },
        "Failed to save profile."
      );

      await syncNow();
    });
  }

  async function submitSemester(
    e: React.FormEvent
  ) {
    e.preventDefault();

    await runOperation(async () => {
      await apiRequest(
        "/api/semesters",
        "POST",
        {
          name: semName.trim(),
          startDate: semStartDate,
          timezone: timezone.trim(),
          weeklyOffDays,
          targetPercent: Number(targetPercent),
        },
        "Failed to create semester."
      );

      setEffectiveFrom(semStartDate);

      await syncNow();
    });
  }

  async function submitTimetable(
    e: React.FormEvent
  ) {
    e.preventDefault();

    if (!activeSemester) {
      setError("Create your semester first.");
      return;
    }

    await runOperation(async () => {
      await apiRequest(
        "/api/timetable",
        "POST",
        {
          semesterId: activeSemester.id,
          effectiveFrom:
            effectiveFrom ||
            activeSemester.startDate,

          slots: slots.map((slot) => ({
            ...slot,
            subjectName:
              slot.subjectName.trim(),
            room:
              slot.room.trim() || null,
            batchSection:
              slot.batchSection.trim() || null,
          })),

          confirmHistoricalReconciliation: true,
        },
        "Failed to save timetable."
      );

      await syncNow();

      router.replace("/today");
    });
  }

  async function skipTimetableForLater() {
    await runOperation(async () => {
      await apiRequest(
        "/api/profile",
        "PATCH",
        {
          onboardingStep: "completed",
        },
        "Failed to complete onboarding."
      );

      await syncNow();

      router.replace("/today");
    });
  }

  if (
    loading ||
    !userId ||
    !profile ||
    step === "completed"
  ) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Loading onboarding...
      </div>
    );
  }

  const stepsOrder = [
    "profile",
    "semester",
    "timetable",
  ];

  const stepIndex = Math.max(
    0,
    stepsOrder.indexOf(step)
  );

  const stepTitle =
    step === "profile"
      ? "Student profile"
      : step === "semester"
        ? "First semester"
        : "Weekly timetable";

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold">
              Set up Study Management
            </h1>

            <p className="text-sm text-slate-500 dark:text-slate-400">
              Step {stepIndex + 1} of 3
              {" — "}
              {stepTitle}
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void signOutSafely()}
          >
            Sign out
          </Button>
        </div>

        <div
          className="grid grid-cols-3 gap-2"
          aria-label="Onboarding progress"
        >
          {stepsOrder.map((item, index) => (
            <div
              key={item}
              className={`h-1.5 rounded-full ${
                index <= stepIndex
                  ? "bg-indigo-600 dark:bg-indigo-500"
                  : "bg-slate-200 dark:bg-slate-800"
              }`}
            />
          ))}
        </div>

        {error && (
          <Alert variant="error">
            {error}
          </Alert>
        )}

        {step === "profile" && (
          <Card>
            <CardHeader>
              <CardTitle>
                Your student profile
              </CardTitle>

              <CardDescription>
                Used on attendance reports and
                timezone-accurate class reminders.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <form
                onSubmit={submitProfile}
                className="space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="onb-name">
                      Display name
                    </FieldLabel>

                    <Input
                      id="onb-name"
                      required
                      value={displayName}
                      onChange={(e) =>
                        setDisplayName(
                          e.target.value
                        )
                      }
                      placeholder="Your name"
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor="onb-batch">
                      Batch / Section (optional)
                    </FieldLabel>

                    <Input
                      id="onb-batch"
                      value={batchSection}
                      onChange={(e) =>
                        setBatchSection(
                          e.target.value
                        )
                      }
                      placeholder="CSE-A / Batch 2"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="onb-college">
                      College
                    </FieldLabel>

                    <Input
                      id="onb-college"
                      required
                      value={college}
                      onChange={(e) =>
                        setCollege(e.target.value)
                      }
                      placeholder="Your college"
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor="onb-course">
                      Course / Program
                    </FieldLabel>

                    <Input
                      id="onb-course"
                      required
                      value={course}
                      onChange={(e) =>
                        setCourse(e.target.value)
                      }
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
                    onChange={(e) =>
                      setTimezone(e.target.value)
                    }
                    placeholder="Asia/Kolkata"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={busy}
                >
                  {busy
                    ? "Saving..."
                    : "Continue"}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {step === "semester" && (
          <Card>
            <CardHeader>
              <CardTitle>
                Start your active semester
              </CardTitle>

              <CardDescription>
                Semesters stay active until you
                manually select End Semester.
                You can choose a start date in the
                past to backfill attendance.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <form
                onSubmit={submitSemester}
                className="space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="onb-sem-name">
                      Semester name
                    </FieldLabel>

                    <Input
                      id="onb-sem-name"
                      required
                      value={semName}
                      onChange={(e) =>
                        setSemName(e.target.value)
                      }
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
                      onChange={(e) =>
                        setSemStartDate(
                          e.target.value
                        )
                      }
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
                      onChange={(e) =>
                        setTargetPercent(
                          Number(e.target.value)
                        )
                      }
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor="onb-sem-tz">
                      Timezone
                    </FieldLabel>

                    <Input
                      id="onb-sem-tz"
                      required
                      value={timezone}
                      onChange={(e) =>
                        setTimezone(e.target.value)
                      }
                    />
                  </div>
                </div>

                <div>
                  <FieldLabel>
                    Weekly off days
                    (default: Sunday)
                  </FieldLabel>

                  <div className="flex flex-wrap gap-2">
                    {DAYS.map((day) => {
                      const active =
                        weeklyOffDays.includes(
                          day.value
                        );

                      return (
                        <button
                          key={day.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setWeeklyOffDays(
                              (previous) =>
                                active
                                  ? previous.filter(
                                      (value) =>
                                        value !== day.value
                                    )
                                  : [
                                      ...previous,
                                      day.value,
                                    ]
                            )
                          }
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                              : "border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                          }`}
                        >
                          {day.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={busy}
                >
                  {busy
                    ? "Creating semester..."
                    : "Create Semester & Continue"}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {step === "timetable" && (
          <Card>
            <CardHeader>
              <CardTitle>
                Add your weekly timetable
              </CardTitle>

              <CardDescription>
                Add a few classes now, or skip
                and set up your timetable later.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <form
                onSubmit={submitTimetable}
                className="space-y-4"
              >
                <div>
                  <FieldLabel htmlFor="onb-eff">
                    From which date does this
                    timetable apply?
                  </FieldLabel>

                  <Input
                    id="onb-eff"
                    type="date"
                    required
                    min={activeSemester?.startDate}
                    value={effectiveFrom}
                    onChange={(e) =>
                      setEffectiveFrom(
                        e.target.value
                      )
                    }
                  />
                </div>

                <div className="space-y-3">
                  {slots.map((slot, index) => (
                    <div
                      key={index}
                      className="rounded-lg border border-slate-200 p-3 space-y-3 dark:border-slate-800"
                    >
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <FieldLabel>
                            Subject / class name
                          </FieldLabel>

                          <Input
                            required
                            value={slot.subjectName}
                            onChange={(e) =>
                              updateSlot(index, {
                                subjectName:
                                  e.target.value,
                              })
                            }
                            placeholder="DBMS"
                          />
                        </div>

                        <div>
                          <FieldLabel>
                            Day of week
                          </FieldLabel>

                          <SelectInput
                            value={slot.dayOfWeek}
                            onChange={(e) =>
                              updateSlot(index, {
                                dayOfWeek:
                                  Number(
                                    e.target.value
                                  ),
                              })
                            }
                          >
                            {DAYS.map((day) => (
                              <option
                                key={day.value}
                                value={day.value}
                              >
                                {day.label}
                              </option>
                            ))}
                          </SelectInput>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-4">
                        <div>
                          <FieldLabel>
                            Start
                          </FieldLabel>

                          <Input
                            type="time"
                            required
                            value={slot.startTime}
                            onChange={(e) =>
                              updateSlot(index, {
                                startTime:
                                  e.target.value,
                              })
                            }
                          />
                        </div>

                        <div>
                          <FieldLabel>
                            End
                          </FieldLabel>

                          <Input
                            type="time"
                            required
                            value={slot.endTime}
                            onChange={(e) =>
                              updateSlot(index, {
                                endTime:
                                  e.target.value,
                              })
                            }
                          />
                        </div>

                        <div>
                          <FieldLabel>
                            Room (optional)
                          </FieldLabel>

                          <Input
                            value={slot.room}
                            onChange={(e) =>
                              updateSlot(index, {
                                room:
                                  e.target.value,
                              })
                            }
                            placeholder="Room 204"
                          />
                        </div>

                        <div>
                          <FieldLabel>
                            Type
                          </FieldLabel>

                          <SelectInput
                            value={slot.classType}
                            onChange={(e) =>
                              updateSlot(index, {
                                classType:
                                  e.target.value as
                                    | "theory"
                                    | "practical",
                              })
                            }
                          >
                            <option value="theory">
                              Theory
                            </option>

                            <option value="practical">
                              Practical
                            </option>
                          </SelectInput>
                        </div>
                      </div>

                      <div className="flex items-end gap-3">
                        <div className="flex-1">
                          <FieldLabel>
                            Batch / Section (optional)
                          </FieldLabel>

                          <Input
                            value={slot.batchSection}
                            onChange={(e) =>
                              updateSlot(index, {
                                batchSection:
                                  e.target.value,
                              })
                            }
                            placeholder="Batch A"
                          />
                        </div>

                        {slots.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label="Remove class"
                            onClick={() =>
                              setSlots(
                                (previous) =>
                                  previous.filter(
                                    (_, i) =>
                                      i !== index
                                  )
                              )
                            }
                          >
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      setSlots((previous) => [
                        ...previous,
                        createSlot(previous.length),
                      ])
                    }
                  >
                    <Plus className="h-4 w-4" />
                    Add another class
                  </Button>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void skipTimetableForLater()
                      }
                    >
                      Set up later
                    </Button>

                    <Button
                      type="submit"
                      disabled={busy}
                    >
                      {busy
                        ? "Saving..."
                        : "Save & Open Dashboard"}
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