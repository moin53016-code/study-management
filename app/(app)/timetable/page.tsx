"use client";

import * as React from "react";
import Link from "next/link";

import {
  AlertTriangle,
  CalendarDays,
  Layers,
  Plus,
  Trash2,
  GraduationCap,
} from "lucide-react";

import { useAppData } from "@/components/providers/AppDataProvider";
import { getUserOfflineDb } from "@/lib/offline/db";
import { ACCOUNT_HEADER, accountMatches } from "@/lib/auth/account-binding";
import { TIMETABLE_CACHE_REVISION } from "@/features/sync/sync-engine";
import type { TimetableVersion, WeeklyClassSlot } from "@/lib/types/domain";

import {
  Alert,
  Button,
  Card,
  CardContent,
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

import {
  analyzeTimetableSlots,
  type SlotCandidate,
} from "@/features/timetable/validation";

import {
  formatReadableDate,
  formatTimeDisplay,
  getTodayDateString,
} from "@/lib/dates/timezone";

import type { RejectedOcrSlot } from "@/lib/ocr/provider";

const DAYS = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
];

const COLORS = [
  "#4f46e5",
  "#0284c7",
  "#059669",
  "#d97706",
  "#db2777",
  "#7c3aed",
];

type ImportedSlot = SlotCandidate & {
  uncertain?: boolean;
  note?: string | null;
};

function isTeachingDay(day: number): boolean {
  return Number.isInteger(day) && day >= 1 && day <= 6;
}

function createEmptySlot(index = 0): ImportedSlot {
  return {
    subjectName: "",
    dayOfWeek: 1,
    startTime: "09:00",
    endTime: "10:00",
    room: "",
    classType: "theory",
    batchSection: "",
    color: COLORS[index % COLORS.length],
  };
}

function RejectedSlotsWarning({
  count,
  slots,
}: {
  count: number;
  slots: RejectedOcrSlot[];
}) {
  if (count === 0) return null;

  return (
    <Alert
      variant="warning"
      title={`${count} extracted ${
        count === 1 ? "class needs" : "classes need"
      } correction`}
    >
      <p className="text-xs leading-relaxed">
        These classes were not imported because their extracted
        details were invalid. Compare them with the original
        image and add or correct missing classes before saving.
      </p>

      {slots.length > 0 && (
        <div className="mt-3 max-h-48 overflow-y-auto space-y-2">
          {slots.map((slot, index) => (
            <div
              key={index}
              className="rounded-lg border border-amber-200 bg-white/50 p-2.5 dark:border-amber-900/60 dark:bg-slate-950/30"
            >
              <p className="text-sm font-semibold">
                {slot.subjectName}
              </p>

              <p className="mt-1 text-xs">
                {DAYS.find(
                  (day) => day.value === slot.dayOfWeek
                )?.label ?? "Unknown day"}
                {" · "}
                {slot.startTime} – {slot.endTime}
              </p>

              <p className="mt-1 text-xs break-words">
                {slot.reason}
              </p>
            </div>
          ))}
        </div>
      )}
    </Alert>
  );
}

export default function TimetablePage() {
  const {
    userId,
    profile,
    activeSemester,
    timetableVersions,
    weeklySlots,
    syncNow,
    isOnline,
    accountFetch,
  } = useAppData();

  const timeFmt = profile?.timeFormat ?? "12h";

  // On the hidden weekly off day, select Monday.
  const [selectedDay, setSelectedDay] =
    React.useState<number>(() => {
      const day = new Date().getDay();
      return isTeachingDay(day) ? day : 1;
    });

  const [chosenVersionId, setSelectedVersionId] =
    React.useState("");

  const selectedVersionId = timetableVersions.some(
    (version) => version.id === chosenVersionId
  )
    ? chosenVersionId
    : timetableVersions[0]?.id ?? "";

  // Timetable editor

  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editorDay, setEditorDay] = React.useState<number | null>(null);
  const [dayPickerOpen, setDayPickerOpen] = React.useState(false);
  const [effectiveFrom, setEffectiveFrom] = React.useState("");
  const [versionLabel, setVersionLabel] = React.useState("");

  const [draftSlots, setDraftSlots] =
    React.useState<ImportedSlot[]>([]);

  const [reconciliationPreview, setReconciliationPreview] =
    React.useState<{
      markedAttendanceCount: number;
      extraClassesCount: number;
      scheduledRegularCount: number;
    } | null>(null);

  const [confirmReconcile, setConfirmReconcile] =
    React.useState(false);

  const [editorError, setEditorError] =
    React.useState<string | null>(null);

  const [saving, setSaving] = React.useState(false);
  const saveInFlight = React.useRef(false);

  const [editorInvalidCount, setEditorInvalidCount] =
    React.useState(0);

  const [editorRejectedSlots, setEditorRejectedSlots] =
    React.useState<RejectedOcrSlot[]>([]);

  const [confirmedOcrReview, setConfirmedOcrReview] =
    React.useState(false);

  if (!activeSemester) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Timetable</h1>

        <Card>
          <CardContent className="py-8 text-center space-y-3">
            <CalendarDays className="mx-auto h-9 w-9 text-indigo-600" />

            <p className="font-medium">No active semester</p>

            <p className="text-sm text-slate-500">
              Start a semester to create your timetable.
            </p>

            <Link href="/semesters">
              <Button size="sm">Go to Semesters</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const activeVersion =
    timetableVersions.find(
      (version) => version.id === selectedVersionId
    ) ??
    timetableVersions[0] ??
    null;

  // Keep every existing slot for version preservation.
  const versionSlots = activeVersion
    ? weeklySlots.filter(
        (slot) => slot.timetableVersionId === activeVersion.id
      )
    : [];

  // Only Monday-Saturday are displayed.
  const visibleSlots = versionSlots.filter(
    (slot) => isTeachingDay(slot.dayOfWeek)
  );

  const visibleDraftCount = draftSlots.filter(
    (slot) => isTeachingDay(slot.dayOfWeek)
  ).length;

  const draftWarnings = analyzeTimetableSlots(draftSlots);

  const needsOcrReview =
    editorInvalidCount > 0 ||
    draftSlots.some((slot) => slot.uncertain);

  function getDefaultEffectiveDate() {
    if (!activeSemester) return "";

    const date =
      timetableVersions.length === 0
        ? activeSemester.startDate
        : getTodayDateString(activeSemester.timezone);

    return date < activeSemester.startDate
      ? activeSemester.startDate
      : date;
  }

  function toDraftSlot(
    slot: (typeof versionSlots)[number]
  ): ImportedSlot {
    return {
      subjectName: slot.subjectNameSnapshot,
      dayOfWeek: slot.dayOfWeek,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room ?? "",
      classType: slot.classType,
      batchSection: slot.batchSection ?? "",
      color: slot.color,
    };
  }

  function resetEditorReview() {
    setEditorError(null);
    setConfirmReconcile(false);
    setReconciliationPreview(null);
    setEditorInvalidCount(0);
    setEditorRejectedSlots([]);
    setConfirmedOcrReview(false);
  }

  function openTimetableEditor(day?: number) {
    if (!activeSemester) return;

    if (versionSlots.length > 0 && day === undefined) {
      setDayPickerOpen(true);
      return;
    }
    setDayPickerOpen(false);
    setEditorDay(day ?? null);
    resetEditorReview();
    setEffectiveFrom(getDefaultEffectiveDate());

    setVersionLabel(
      versionSlots.length === 0
        ? "Initial timetable"
        : "Updated timetable"
    );

    const existing = versionSlots.filter(slot => day === undefined || slot.dayOfWeek === day).map(toDraftSlot);

    // Retain hidden existing slots without exposing their
    // day as a selectable option in the editor.
    if (!existing.some((slot) => day === undefined ? isTeachingDay(slot.dayOfWeek) : slot.dayOfWeek === day)) {
      existing.push({ ...createEmptySlot(existing.length), dayOfWeek: day ?? 1 });
    }

    setDraftSlots(existing);
    setEditorOpen(true);
  }

  function resetSlotConfirmations() {
    setConfirmedOcrReview(false);
    setConfirmReconcile(false);
    setReconciliationPreview(null);
  }

  function updateDraftSlot(
    index: number,
    changes: Partial<SlotCandidate>
  ) {
    setDraftSlots((previous) =>
      previous.map((slot, i) =>
        i === index && isTeachingDay(slot.dayOfWeek)
          ? { ...slot, ...changes }
          : slot
      )
    );

    resetSlotConfirmations();
  }

  function removeDraftSlot(index: number) {
    setDraftSlots((previous) =>
      previous.filter(
        (slot, i) =>
          i !== index || !isTeachingDay(slot.dayOfWeek)
      )
    );

    resetSlotConfirmations();
  }

  function addDraftSlot() {
    setDraftSlots((previous) => [
      ...previous,
      { ...createEmptySlot(previous.length), dayOfWeek: editorDay ?? 1 },
    ]);

    resetSlotConfirmations();
  }

  async function saveTimetable(event: React.FormEvent) {
    event.preventDefault();

    if (!activeSemester || saveInFlight.current) return;

    setEditorError(null);

    if (!isOnline) {
      setEditorError(
        "Saving a timetable requires an internet connection."
      );
      return;
    }

    if (needsOcrReview && !confirmedOcrReview) {
      setEditorError(
        "Review the missing or uncertain classes before saving."
      );
      return;
    }

    if (editorDay === null && visibleDraftCount === 0) {
      setEditorError("Add at least one class before saving.");
      return;
    }

    const invalidSlot = draftSlots.find(
      (slot) =>
        !slot.subjectName.trim() ||
        !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(slot.startTime) ||
        !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(slot.endTime) ||
        slot.endTime <= slot.startTime
    );

    if (invalidSlot) {
      setEditorError(
        `Check the subject and time range for ${
          invalidSlot.subjectName || "the incomplete class"
        }. End time must be after start time.`
      );
      return;
    }

    saveInFlight.current = true;
    setSaving(true);

    try {
      const res = await accountFetch("/api/timetable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          semesterId: activeSemester.id,
          effectiveFrom,
          dayOfWeek: editorDay ?? undefined,
          label: versionLabel.trim() || undefined,

          // A day-scoped update sends only that day's slots; the server preserves other days.
          slots: draftSlots.map((slot) => ({
            subjectName: slot.subjectName.trim(),
            dayOfWeek: slot.dayOfWeek,
            startTime: slot.startTime,
            endTime: slot.endTime,
            room: slot.room?.trim() || null,
            classType: slot.classType,
            batchSection: slot.batchSection?.trim() || null,
            color: slot.color,
          })),

          confirmHistoricalReconciliation: confirmReconcile,
        }),
      });

      const json = await res.json();

      if (
        res.status === 409 &&
        json.code === "TIMETABLE_RECONCILIATION_REQUIRED"
      ) {
        setReconciliationPreview(json.details);
        setEditorError(json.error);
        return;
      }

      if (!res.ok) {
        setEditorError(json.error ?? "Failed to save timetable");
        return;
      }

      // Persist the acknowledged server version, not an optimistic guess.
      // Do not touch attendance or queued offline mutations here.
      const version = json.version as TimetableVersion | undefined;
      const slots = json.slots as WeeklyClassSlot[] | undefined;
      if (!userId || !accountMatches(res.headers.get(ACCOUNT_HEADER), userId) ||
          !version?.id || version.userId !== userId || version.semesterId !== activeSemester.id ||
          !Array.isArray(slots) || !slots.every(slot => slot.userId === userId &&
            slot.semesterId === activeSemester.id && slot.timetableVersionId === version.id)) {
        setEditorError("The server acknowledged the save, but the response could not be verified. Refresh before editing again.");
        void syncNow({ fresh: true });
        return;
      }
      try {
        const db = getUserOfflineDb(userId);
        await db.transaction("rw", [db.timetableVersions, db.weeklySlots, db.meta], async () => {
          await db.timetableVersions.put(version);
          await db.weeklySlots.where("timetableVersionId").equals(version.id).delete();
          if (slots.length) await db.weeklySlots.bulkPut(slots);
          await db.meta.put({ key: TIMETABLE_CACHE_REVISION, value: crypto.randomUUID() });
        });
      } catch {
        setEditorError("Timetable saved on the server, but local cache could not be refreshed. Reload before editing again.");
        void syncNow({ fresh: true });
        return;
      }
      setSelectedVersionId(version.id);
      setEditorOpen(false);
      setReconciliationPreview(null);
      setConfirmReconcile(false);
      void syncNow({ fresh: true });
    } catch (error) {
      setEditorError(
        error instanceof Error
          ? error.message
          : "Failed to save timetable"
      );
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  }

  function getDaySlots(day: number) {
    return visibleSlots
      .filter((slot) => slot.dayOfWeek === day)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }

  function renderWeeklyClass(
    slot: (typeof visibleSlots)[number]
  ) {
    return (
      <div
        key={slot.id}
        className="rounded-lg border border-slate-200 p-2.5 space-y-1.5 dark:border-slate-800"
      >
        <div className="flex items-start gap-2">
          <span
            className="mt-0.5 h-4 w-1 rounded-full shrink-0"
            style={{ backgroundColor: slot.color }}
          />

          <p className="font-semibold text-sm break-words min-w-0">
            {slot.subjectNameSnapshot}
          </p>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {formatTimeDisplay(slot.startTime, timeFmt)}
          {" – "}
          {formatTimeDisplay(slot.endTime, timeFmt)}
        </p>

        <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-400">
          <span className="capitalize">{slot.classType}</span>

          {slot.room && <span>· {slot.room}</span>}

          {slot.batchSection && (
            <span>· {slot.batchSection}</span>
          )}
        </div>
      </div>
    );
  }

  const mobileSlots = getDaySlots(selectedDay);

  return (
    <div className="space-y-5">
      {/* Page heading */}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Timetable
          </h1>

          <p className="text-sm text-slate-500 dark:text-slate-400">
            {activeSemester.name} · Weekly schedule
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => openTimetableEditor()}
          >
            <Plus className="h-4 w-4" />

            {versionSlots.length === 0
              ? "Create Timetable"
              : "Update Timetable"}
          </Button>
        </div>
      </div>

      {/* Version selector */}

      {timetableVersions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Layers className="h-3.5 w-3.5" />
            Timetable Version:
          </span>

          <SelectInput
            aria-label="Select timetable version"
            value={activeVersion?.id ?? ""}
            onChange={(event) =>
              setSelectedVersionId(event.target.value)
            }
            className="w-auto h-9 text-xs"
          >
            {timetableVersions.map((version) => (
              <option
                key={version.id}
                value={version.id}
              >
                v{version.versionNumber} · Effective{" "}
                {formatReadableDate(version.effectiveFrom)}
                {" "}
                ({version.label})
              </option>
            ))}
          </SelectInput>
        </div>
      )}

      {/* Compact empty state without duplicate buttons */}

      {visibleSlots.length === 0 ? (
        <Card>
          <CardContent className="py-7 text-center space-y-2">
            <CalendarDays className="mx-auto h-9 w-9 text-indigo-600" />

            <h2 className="text-base font-semibold">
              No weekly classes yet
            </h2>

            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Create a timetable manually or import your course schedule.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile timetable: Monday-Saturday */}

          <div className="md:hidden space-y-3">
            <div
              className="grid grid-cols-6 gap-1"
              role="tablist"
              aria-label="Day of week"
            >
              {DAYS.map((day) => {
                const isOff =
                  activeSemester.weeklyOffDays.includes(day.value);

                const active = selectedDay === day.value;

                return (
                  <button
                    key={day.value}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => setSelectedDay(day.value)}
                    className={`rounded-lg px-1 py-2 text-xs font-medium border transition-colors ${
                      active
                        ? "border-indigo-600 bg-indigo-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    }`}
                  >
                    {day.short}

                    {isOff && (
                      <span className="block text-[9px] opacity-70">
                        Off
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>
                    {DAYS.find(
                      (day) => day.value === selectedDay
                    )?.label}
                  </CardTitle>

                  <span className="text-xs text-slate-500">
                    {mobileSlots.length} classes
                  </span>
                </div>
              </CardHeader>

              <CardContent className="space-y-2">
                {mobileSlots.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    {activeSemester.weeklyOffDays.includes(selectedDay)
                      ? "Weekly off"
                      : "No classes scheduled"}
                  </p>
                ) : (
                  mobileSlots.map(renderWeeklyClass)
                )}
              </CardContent>
            </Card>
          </div>

          {/* Desktop: six cards, no stretched empty boxes */}

          <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
            {DAYS.map((day) => {
              const daySlots = getDaySlots(day.value);

              const isOff =
                activeSemester.weeklyOffDays.includes(day.value);

              return (
                <Card key={day.value}>
                  <CardHeader className="pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="text-sm">
                        {day.label}
                      </CardTitle>

                      {isOff ? (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                          Weekly Off
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">
                          {daySlots.length} classes
                        </span>
                      )}
                    </div>
                  </CardHeader>

                  <CardContent className="pt-3 space-y-2">
                    {daySlots.length === 0 ? (
                      <p className="text-xs text-slate-400 py-1">
                        {isOff ? "No scheduled classes" : "No classes"}
                      </p>
                    ) : (
                      daySlots.map(renderWeeklyClass)
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      <Dialog open={dayPickerOpen} onOpenChange={setDayPickerOpen}>
        <DialogContent>
          <DialogTitle>Update Timetable</DialogTitle>
          <DialogDescription>Select the day you want to update.</DialogDescription>
          <div className="mt-4 grid gap-2">
            {DAYS.map(day => (
              <Button key={day.value} variant="outline" className="justify-between" onClick={() => openTimetableEditor(day.value)}>
                {day.label}<span className="text-xs text-slate-500">{getDaySlots(day.value).length} classes</span>
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Manual and imported timetable editor */}

      <Dialog
        open={editorOpen}
        onOpenChange={(open) => {
          if (!saveInFlight.current) {
            setEditorOpen(open);
          }
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogTitle>
            {versionSlots.length === 0
              ? "Create Weekly Timetable"
              : editorDay === null ? "Update Weekly Timetable" : `Edit ${DAYS.find(day => day.value === editorDay)?.label}`}
          </DialogTitle>

          <DialogDescription>
            Choose an effective date to preserve earlier timetable
            and attendance history.
          </DialogDescription>

          <form
            onSubmit={saveTimetable}
            className="mt-4 space-y-4"
          >
            {editorError && (
              <Alert variant="error">{editorError}</Alert>
            )}

            <fieldset disabled={saving} className="space-y-4">
              <RejectedSlotsWarning
                count={editorInvalidCount}
                slots={editorRejectedSlots}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel htmlFor="tt-eff-date">
                    Effective from
                  </FieldLabel>

                  <Input
                    id="tt-eff-date"
                    type="date"
                    required
                    min={activeSemester.startDate}
                    value={effectiveFrom}
                    onChange={(event) => {
                      setEffectiveFrom(event.target.value);
                      setConfirmReconcile(false);
                      setReconciliationPreview(null);
                    }}
                  />
                </div>

                <div>
                  <FieldLabel htmlFor="tt-ver-label">
                    Version label (optional)
                  </FieldLabel>

                  <Input
                    id="tt-ver-label"
                    value={versionLabel}
                    maxLength={100}
                    onChange={(event) =>
                      setVersionLabel(event.target.value)
                    }
                    placeholder="BCA-4 Timetable"
                  />
                </div>
              </div>

              {draftWarnings.length > 0 && (
                <Alert variant="warning" title="Schedule Warnings">
                  <ul className="list-disc pl-4 space-y-1 text-xs">
                    {draftWarnings.map((warning, index) => (
                      <li key={index}>{warning.message}</li>
                    ))}
                  </ul>
                </Alert>
              )}

              {reconciliationPreview && (
                <Alert
                  variant="warning"
                  title="Historical Reconciliation Required"
                >
                  <p className="mb-2 text-xs">
                    On or after {effectiveFrom}, there are{" "}
                    <strong>
                      {reconciliationPreview.markedAttendanceCount}
                    </strong>{" "}
                    already-marked attendance records and{" "}
                    <strong>
                      {reconciliationPreview.extraClassesCount}
                    </strong>{" "}
                    extra classes. Existing marked attendance and
                    extra classes will be preserved.
                  </p>

                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmReconcile}
                      onChange={(event) =>
                        setConfirmReconcile(event.target.checked)
                      }
                    />
                    <span>
                      Confirm updating the schedule from{" "}
                      {effectiveFrom} while preserving marked history.
                    </span>
                  </label>
                </Alert>
              )}

              {/* Editable Monday-Saturday slots only */}

              <div className="space-y-3 max-h-[42vh] overflow-y-auto pr-1">
                {draftSlots.map((slot, index) => ({slot, index})).filter(({slot}) => editorDay === null || slot.dayOfWeek === editorDay).sort((a,b) => a.slot.dayOfWeek - b.slot.dayOfWeek || a.slot.startTime.localeCompare(b.slot.startTime)).map(({slot, index}) => {
                  // Hidden existing records remain in state and
                  // in the save payload, but are not rendered.
                  if (!isTeachingDay(slot.dayOfWeek)) return null;

                  return (
                    <div
                      key={index}
                      className="rounded-lg border border-slate-200 p-3 space-y-2.5 dark:border-slate-800"
                    >
                      {slot.uncertain && (
                        <div className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>
                            {slot.note ||
                              "AI marked this class as uncertain. Verify its details."}
                          </span>
                        </div>
                      )}

                      <div className="grid gap-2.5 sm:grid-cols-4">
                        <div className="sm:col-span-2">
                          <FieldLabel>Subject / class name</FieldLabel>

                          <Input
                            required
                            maxLength={100}
                            value={slot.subjectName}
                            onChange={(event) =>
                              updateDraftSlot(index, {
                                subjectName: event.target.value,
                              })
                            }
                            placeholder="Operating Systems"
                          />
                        </div>

                        <div>
                          <FieldLabel>Day</FieldLabel>

                          <SelectInput
                            disabled={editorDay !== null}
                            value={slot.dayOfWeek}
                            onChange={(event) =>
                              updateDraftSlot(index, {
                                dayOfWeek: Number(event.target.value),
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

                        <div>
                          <FieldLabel>Type</FieldLabel>

                          <SelectInput
                            value={slot.classType}
                            onChange={(event) =>
                              updateDraftSlot(index, {
                                classType: event.target.value as
                                  | "theory"
                                  | "practical",
                              })
                            }
                          >
                            <option value="theory">Theory</option>
                            <option value="practical">Practical</option>
                          </SelectInput>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 items-end">
                        <div>
                          <FieldLabel>Start</FieldLabel>
                          <Input
                            type="time"
                            required
                            value={slot.startTime}
                            onChange={(event) =>
                              updateDraftSlot(index, {
                                startTime: event.target.value,
                              })
                            }
                          />
                        </div>

                        <div>
                          <FieldLabel>End</FieldLabel>
                          <Input
                            type="time"
                            required
                            value={slot.endTime}
                            onChange={(event) =>
                              updateDraftSlot(index, {
                                endTime: event.target.value,
                              })
                            }
                          />
                        </div>

                        <div>
                          <FieldLabel>Room</FieldLabel>
                          <Input
                            maxLength={50}
                            value={slot.room ?? ""}
                            onChange={(event) =>
                              updateDraftSlot(index, {
                                room: event.target.value,
                              })
                            }
                            placeholder="Optional"
                          />
                        </div>

                        <div>
                          <FieldLabel>Batch</FieldLabel>
                          <Input
                            maxLength={40}
                            value={slot.batchSection ?? ""}
                            onChange={(event) =>
                              updateDraftSlot(index, {
                                batchSection: event.target.value,
                              })
                            }
                            placeholder="Optional"
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <input
                            aria-label="Class color"
                            type="color"
                            value={slot.color}
                            onChange={(event) =>
                              updateDraftSlot(index, {
                                color: event.target.value,
                              })
                            }
                            className="h-9 w-11 cursor-pointer rounded border border-slate-200 bg-transparent"
                          />

                          {(editorDay !== null || visibleDraftCount > 1) && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label="Remove slot"
                              onClick={() => removeDraftSlot(index)}
                            >
                              <Trash2 className="h-4 w-4 text-red-500" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {needsOcrReview && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900/60 dark:bg-amber-950/30">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={confirmedOcrReview}
                      onChange={(event) =>
                        setConfirmedOcrReview(event.target.checked)
                      }
                    />

                    <span className="text-xs leading-relaxed">
                      I have compared the extracted timetable with
                      the original image, checked uncertain timings,
                      and added or corrected missing classes as needed.
                    </span>
                  </label>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addDraftSlot}
                >
                  <Plus className="h-4 w-4" />
                  Add Slot
                </Button>

                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditorOpen(false)}
                  >
                    Cancel
                  </Button>

                  <Button
                    type="submit"
                    disabled={
                      saving ||
                      !isOnline ||
                      (needsOcrReview && !confirmedOcrReview)
                    }
                  >
                    {saving
                      ? "Saving..."
                      : "Save Timetable Version"}
                  </Button>
                </div>
              </div>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>

    </div>
  );
}
