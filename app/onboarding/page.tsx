"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  UserRound,
  GraduationCap,
  ArrowRight,
  CheckCircle2,
  Loader2,
} from "lucide-react";

import {
  useAppData,
} from "@/components/providers/AppDataProvider";

import {
  AUTH_PREVIEW_ONLY,
} from "@/lib/auth/client";

import {
  getTodayDateString,
} from "@/lib/dates/timezone";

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
} from "@/components/ui/primitives";

const DAYS = [
  { value: 0, label: "Sun" },
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

export default function OnboardingPage() {
  if (AUTH_PREVIEW_ONLY) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>
              Authentication preview
            </CardTitle>

            <CardDescription>
              Academic onboarding is disabled
              during authentication preview
              testing.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <Link
              href="/login"
              className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Back to sign in
            </Link>
          </CardContent>
        </Card>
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
    authError,
    profile,
    syncError,
    syncNow,
  } = useAppData();

  React.useEffect(() => {
    if (loading || authError) {
      return;
    }

    if (!userId) {
      router.replace("/login");
    } else if (
      profile?.onboardingStep === "completed"
    ) {
      router.replace("/today");
    }
  }, [
    loading,
    authError,
    userId,
    profile?.onboardingStep,
    router,
  ]);

  if (
    authError ||
    (
      !loading &&
      userId &&
      !profile &&
      syncError
    )
  ) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="w-full max-w-md space-y-4">
          <Alert variant="error">
            {authError ?? syncError}
          </Alert>

          <Button
            type="button"
            className="w-full"
            onClick={() =>
              authError
                ? window.location.reload()
                : void syncNow()
            }
          >
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (
    loading ||
    !userId ||
    !profile ||
    profile.onboardingStep === "completed"
  ) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading Study Management...
        </div>
      </div>
    );
  }

  // Keep compatibility with older saved
  // onboarding states without showing
  // the removed timetable step.
  const step =
    profile.onboardingStep === "password" ||
    profile.onboardingStep === "profile"
      ? "profile"
      : "semester";

  return (
    <AcademicOnboardingForm
      key={`${userId}:${step}`}
      step={step}
    />
  );
}

function AcademicOnboardingForm({
  step,
}: {
  step: "profile" | "semester";
}) {
  const {
    profile,
    activeSemester,
    syncNow,
    syncError,
    signOutSafely,
    accountFetch,
    isOnline,
  } = useAppData();

  const [error, setError] =
    React.useState<string | null>(null);

  const [busy, setBusy] =
    React.useState(false);

  const requestInProgress =
    React.useRef(false);

  // Step 1: Student profile

  const [displayName, setDisplayName] =
    React.useState(
      profile?.displayName ?? ""
    );

  const [college, setCollege] =
    React.useState(
      profile?.college ?? ""
    );

  const [course, setCourse] =
    React.useState(
      profile?.course ?? ""
    );

  const [batchSection, setBatchSection] =
    React.useState(
      profile?.batchSection ?? ""
    );

  const [timezone, setTimezone] =
    React.useState(() => {
      if (
        profile?.timezone &&
        profile.timezone !== "UTC"
      ) {
        return profile.timezone;
      }

      return (
        Intl.DateTimeFormat()
          .resolvedOptions()
          .timeZone || "UTC"
      );
    });

  // Step 2: Semester setup

  const [semName, setSemName] =
    React.useState(
      activeSemester?.name ??
        "Fall / Winter Semester"
    );

  const [semStartDate, setSemStartDate] =
    React.useState(
      () =>
        activeSemester?.startDate ??
        getTodayDateString(timezone)
    );

  const [targetPercent, setTargetPercent] =
    React.useState(
      activeSemester?.targetPercent ??
        profile?.defaultTargetPercent ??
        75
    );

  const [weeklyOffDays, setWeeklyOffDays] =
    React.useState<number[]>(
      activeSemester?.weeklyOffDays ?? [0]
    );

  const stepNumber =
    step === "profile" ? 1 : 2;

  async function runOperation(
    action: () => Promise<void>
  ) {
    if (requestInProgress.current) {
      return;
    }

    if (!isOnline) {
      setError(
        "Connect to the internet to complete onboarding."
      );

      return;
    }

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
    fallback: string
  ) {
    const response = await accountFetch(
      url,
      {
        method,

        headers:
          body !== undefined
            ? {
                "Content-Type":
                  "application/json",
              }
            : undefined,

        body:
          body !== undefined
            ? JSON.stringify(body)
            : undefined,
      }
    );

    const result = await response
      .json()
      .catch(() => null);

    if (!response.ok) {
      throw new Error(
        typeof result?.error === "string"
          ? result.error
          : fallback
      );
    }

    return result;
  }

  async function submitProfile(
    event: React.FormEvent
  ) {
    event.preventDefault();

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

          defaultTargetPercent:
            targetPercent,

          onboardingStep: "semester",
        },
        "Failed to save your profile."
      );

      await syncNow();
    });
  }

  async function submitSemester(
    event: React.FormEvent
  ) {
    event.preventDefault();

    await runOperation(async () => {
      // Read the current server state before
      // creating a semester. This also handles
      // users who already completed semester
      // creation but did not finish onboarding.

      const existing =
        await apiRequest(
          "/api/semesters",
          "GET",
          undefined,
          "Failed to check your semesters."
        );

      if (
        !Array.isArray(existing?.semesters)
      ) {
        throw new Error(
          "Unable to verify your existing semesters."
        );
      }

      const semesters =
        existing.semesters as {
          status: string;
        }[];

      const alreadyHasActiveSemester =
        semesters.some(
          (semester) =>
            semester.status === "active"
        );

      if (!alreadyHasActiveSemester) {
        await apiRequest(
          "/api/semesters",
          "POST",
          {
            name: semName.trim(),

            startDate: semStartDate,

            timezone: timezone.trim(),

            weeklyOffDays,

            targetPercent:
              Number(targetPercent),
          },
          "Failed to create your semester."
        );
      }

      // The existing semester repository may
      // set onboardingStep to "timetable".
      // Complete onboarding immediately,
      // without requiring a timetable.

      await apiRequest(
        "/api/profile",
        "PATCH",
        {
          onboardingStep: "completed",
        },
        "Your semester is available, but onboarding could not be completed. Please retry."
      );

      await syncNow();

      // Start the dashboard with fresh
      // account-scoped application state.
      window.location.replace("/today");
    });
  }

  function toggleWeeklyOff(day: number) {
    setWeeklyOffDays((previous) => {
      if (previous.includes(day)) {
        return previous.filter(
          (value) => value !== day
        );
      }

      if (previous.length >= 6) {
        return previous;
      }

      return [...previous, day];
    });
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950 sm:py-12">
      <div className="mx-auto max-w-xl space-y-6">

        <div className="flex items-center justify-between">

          <div className="flex items-center gap-3">

            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-sm font-bold text-white">
              SM
            </div>

            <div>
              <h1 className="text-base font-semibold tracking-tight">
                Study Management
              </h1>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Let&apos;s get you started
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() =>
              void signOutSafely()
            }
          >
            Sign out
          </Button>
        </div>

        {/* Two-step progress indicator */}

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Step {stepNumber} of 2
            </p>

            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {stepNumber === 1
                ? "50%"
                : "100%"}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="h-1.5 rounded-full bg-indigo-600 dark:bg-indigo-500" />

            <div
              className={`h-1.5 rounded-full ${
                step === "semester"
                  ? "bg-indigo-600 dark:bg-indigo-500"
                  : "bg-slate-200 dark:bg-slate-800"
              }`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">

            <div className="flex items-center gap-2">

              {step === "semester" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <UserRound className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              )}

              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Student Profile
              </span>
            </div>

            <div className="flex items-center gap-2">

              <GraduationCap
                className={`h-4 w-4 ${
                  step === "semester"
                    ? "text-indigo-600 dark:text-indigo-400"
                    : "text-slate-400"
                }`}
              />

              <span
                className={`text-xs font-medium ${
                  step === "semester"
                    ? "text-slate-700 dark:text-slate-300"
                    : "text-slate-400"
                }`}
              >
                Semester Setup
              </span>
            </div>
          </div>
        </div>

        {!isOnline && (
          <Alert variant="warning">
            Connect to the internet to
            complete your account setup.
          </Alert>
        )}

        {error && (
          <Alert variant="error">
            {error}
          </Alert>
        )}

        {!error && syncError && (
          <Alert variant="warning">
            {syncError}
          </Alert>
        )}

        {/* Step 1: Student profile */}

        {step === "profile" && (
          <Card>
            <CardHeader className="space-y-3">

              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60">
                <UserRound className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
              </div>

              <div className="space-y-1">
                <CardTitle className="text-xl">
                  Tell us about yourself
                </CardTitle>

                <CardDescription>
                  Personalize your academic
                  workspace and attendance
                  reports.
                </CardDescription>
              </div>
            </CardHeader>

            <CardContent>
              <form onSubmit={submitProfile}>
                <fieldset
                  disabled={busy}
                  className="space-y-5"
                >
                  <div>
                    <FieldLabel htmlFor="onb-name">
                      Full name
                    </FieldLabel>

                    <Input
                      id="onb-name"
                      required
                      maxLength={80}
                      autoComplete="name"
                      value={displayName}
                      onChange={(event) =>
                        setDisplayName(
                          event.target.value
                        )
                      }
                      placeholder="Enter your full name"
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor="onb-college">
                      College / Institution
                    </FieldLabel>

                    <Input
                      id="onb-college"
                      required
                      maxLength={120}
                      value={college}
                      onChange={(event) =>
                        setCollege(
                          event.target.value
                        )
                      }
                      placeholder="Enter your college name"
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">

                    <div>
                      <FieldLabel htmlFor="onb-course">
                        Course / Program
                      </FieldLabel>

                      <Input
                        id="onb-course"
                        required
                        maxLength={120}
                        value={course}
                        onChange={(event) =>
                          setCourse(
                            event.target.value
                          )
                        }
                        placeholder="B.Tech Computer Science"
                      />
                    </div>

                    <div>
                      <FieldLabel htmlFor="onb-batch">
                        Batch / Section (optional)
                      </FieldLabel>

                      <Input
                        id="onb-batch"
                        maxLength={40}
                        value={batchSection}
                        onChange={(event) =>
                          setBatchSection(
                            event.target.value
                          )
                        }
                        placeholder="CSE-A"
                      />
                    </div>
                  </div>

                  <div>
                    <FieldLabel htmlFor="onb-timezone">
                      Timezone
                    </FieldLabel>

                    <Input
                      id="onb-timezone"
                      required
                      value={timezone}
                      onChange={(event) =>
                        setTimezone(
                          event.target.value
                        )
                      }
                      placeholder="Asia/Kolkata"
                    />

                    <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500">
                      Used for accurate class
                      timings and reminders.
                    </p>
                  </div>

                  <Button
                    type="submit"
                    size="lg"
                    disabled={busy || !isOnline}
                    className="w-full rounded-xl"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Saving profile...
                      </>
                    ) : (
                      <>
                        Continue
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>
                </fieldset>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Step 2: Semester setup */}

        {step === "semester" && (
          <Card>
            <CardHeader className="space-y-3">

              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60">
                <GraduationCap className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
              </div>

              <div className="space-y-1">
                <CardTitle className="text-xl">
                  {activeSemester
                    ? "You're almost ready"
                    : "Set up your semester"}
                </CardTitle>

                <CardDescription>
                  {activeSemester
                    ? "Your semester is already available. Finish setup to open your dashboard."
                    : "Configure your current semester and attendance goals."}
                </CardDescription>
              </div>
            </CardHeader>

            <CardContent>
              <form onSubmit={submitSemester}>
                <fieldset
                  disabled={busy}
                  className="space-y-5"
                >
                  {activeSemester ? (
                    <Alert
                      variant="success"
                      title="Semester created"
                    >
                      {activeSemester.name}

                      <p className="mt-1 text-xs">
                        Start date:{" "}
                        {activeSemester.startDate}
                      </p>
                    </Alert>
                  ) : (
                    <>
                      <div>
                        <FieldLabel htmlFor="onb-sem-name">
                          Semester name
                        </FieldLabel>

                        <Input
                          id="onb-sem-name"
                          required
                          maxLength={80}
                          value={semName}
                          onChange={(event) =>
                            setSemName(
                              event.target.value
                            )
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
                          onChange={(event) =>
                            setSemStartDate(
                              event.target.value
                            )
                          }
                        />

                        <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500">
                          You can select a past
                          date if your semester
                          has already started.
                        </p>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">

                        <div>
                          <FieldLabel htmlFor="onb-target">
                            Attendance target (%)
                          </FieldLabel>

                          <Input
                            id="onb-target"
                            type="number"
                            min={1}
                            max={100}
                            required
                            value={targetPercent}
                            onChange={(event) =>
                              setTargetPercent(
                                Number(
                                  event.target.value
                                )
                              )
                            }
                          />
                        </div>

                        <div>
                          <FieldLabel htmlFor="onb-sem-tz">
                            Semester timezone
                          </FieldLabel>

                          <Input
                            id="onb-sem-tz"
                            required
                            value={timezone}
                            onChange={(event) =>
                              setTimezone(
                                event.target.value
                              )
                            }
                          />
                        </div>
                      </div>

                      <div>
                        <FieldLabel>
                          Weekly off days
                        </FieldLabel>

                        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                          Select the days when
                          you normally have no
                          classes.
                        </p>

                        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">

                          {DAYS.map((day) => {
                            const selected =
                              weeklyOffDays.includes(
                                day.value
                              );

                            return (
                              <button
                                key={day.value}
                                type="button"
                                aria-pressed={selected}
                                disabled={
                                  !selected &&
                                  weeklyOffDays.length >= 6
                                }
                                onClick={() =>
                                  toggleWeeklyOff(
                                    day.value
                                  )
                                }
                                className={[
                                  "h-10 rounded-lg border text-xs font-medium transition-colors",
                                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                                  "disabled:opacity-40",
                                  selected
                                    ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300",
                                ].join(" ")}
                              >
                                {day.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}

                  <Button
                    type="submit"
                    size="lg"
                    disabled={busy || !isOnline}
                    className="w-full rounded-xl"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Preparing your dashboard...
                      </>
                    ) : (
                      <>
                        Get Started
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>
                </fieldset>
              </form>
            </CardContent>
          </Card>
        )}

        <p className="text-center text-xs text-slate-400 dark:text-slate-500">
          You can update your preferences later
          from Settings.
        </p>
      </div>
    </div>
  );
}