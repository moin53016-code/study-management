"use client";

import * as React from "react";
import Link from "next/link";

import {
  AlertTriangle,
  CalendarDays,
  ImageUp,
  Layers,
  Plus,
  Trash2,
  GraduationCap,
  Sparkles,
  Loader2,
  CheckCircle2,
} from "lucide-react";

import { useAppData } from "@/components/providers/AppDataProvider";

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
} from "@/lib/dates/timezone";

import type {
  RejectedOcrSlot,
} from "@/lib/ocr/provider";

const DAYS = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
  { value: 0, short: "Sun", label: "Sunday" },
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
        These classes were not imported because their
        extracted details were invalid. Compare them
        with the original image and add the missing
        classes manually before saving.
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
    profile,
    activeSemester,
    timetableVersions,
    weeklySlots,
    syncNow,
    isOnline,
    accountFetch,
  } = useAppData();

  const timeFmt = profile?.timeFormat ?? "12h";

  const [selectedDay, setSelectedDay] =
    React.useState<number>(() => new Date().getDay());

  const [chosenVersionId, setSelectedVersionId] =
    React.useState("");

  const selectedVersionId = timetableVersions.some(
    (version) => version.id === chosenVersionId
  )
    ? chosenVersionId
    : timetableVersions[0]?.id ?? "";

  // Timetable editor state

  const [editorOpen, setEditorOpen] =
    React.useState(false);

  const [effectiveFrom, setEffectiveFrom] =
    React.useState("");

  const [versionLabel, setVersionLabel] =
    React.useState("");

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

  const [saving, setSaving] =
    React.useState(false);

  const saveInFlight = React.useRef(false);

  const [editorInvalidCount, setEditorInvalidCount] =
    React.useState(0);

  const [editorRejectedSlots, setEditorRejectedSlots] =
    React.useState<RejectedOcrSlot[]>([]);

  const [confirmedOcrReview, setConfirmedOcrReview] =
    React.useState(false);

  // Image import state

  const [importOpen, setImportOpen] =
    React.useState(false);

  const [previewUrl, setPreviewUrl] =
    React.useState<string | null>(null);

  const [selectedFile, setSelectedFile] =
    React.useState<File | null>(null);

  const [courseLabel, setCourseLabel] =
    React.useState("");

  const [importedCourseLabel, setImportedCourseLabel] =
    React.useState("");

  const [extracting, setExtracting] =
    React.useState(false);

  const [importMessage, setImportMessage] =
    React.useState<string | null>(null);

  const [importError, setImportError] =
    React.useState<string | null>(null);

  const [extractedSlots, setExtractedSlots] =
    React.useState<ImportedSlot[]>([]);

  const [batchesDetected, setBatchesDetected] =
    React.useState<string[]>([]);

  const [selectedBatch, setSelectedBatch] =
    React.useState("");

  const [invalidCount, setInvalidCount] =
    React.useState(0);

  const [rejectedSlots, setRejectedSlots] =
    React.useState<RejectedOcrSlot[]>([]);

  const extractInFlight = React.useRef(false);

  React.useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  if (!activeSemester) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">
          Timetable
        </h1>

        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <CalendarDays className="mx-auto h-9 w-9 text-indigo-600" />

            <p className="font-medium">
              No active semester
            </p>

            <p className="text-sm text-slate-500">
              Start a semester before creating a
              weekly timetable.
            </p>

            <Link href="/semesters">
              <Button size="sm">
                Go to Semesters
              </Button>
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

  const visibleSlots = activeVersion
    ? weeklySlots.filter(
        (slot) =>
          slot.timetableVersionId === activeVersion.id
      )
    : [];

  const draftWarnings =
    analyzeTimetableSlots(draftSlots);

  const filteredImportedSlots =
    selectedBatch === ""
      ? extractedSlots
      : extractedSlots.filter(
          (slot) =>
            !slot.batchSection ||
            slot.batchSection.trim().toLowerCase() ===
              selectedBatch.toLowerCase()
        );

  const needsOcrReview =
    editorInvalidCount > 0 ||
    draftSlots.some((slot) => slot.uncertain);

  function getDefaultEffectiveDate() {
    if (!activeSemester) return "";

    const date =
      visibleSlots.length === 0
        ? activeSemester.startDate
        : new Date().toISOString().slice(0, 10);

    return date < activeSemester.startDate
      ? activeSemester.startDate
      : date;
  }

  function clearExtractionResults() {
    setExtractedSlots([]);
    setBatchesDetected([]);
    setSelectedBatch("");
    setImportedCourseLabel("");
    setInvalidCount(0);
    setRejectedSlots([]);
    setImportError(null);
    setImportMessage(null);
  }

  function openImageImport() {
    if (extractInFlight.current) return;

    clearExtractionResults();
    setSelectedFile(null);
    setPreviewUrl(null);

    setCourseLabel(
      (previous) =>
        previous || profile?.course?.trim() || ""
    );

    setImportOpen(true);
  }

  function closeImageImport() {
    if (extractInFlight.current) return;

    setImportOpen(false);
    setSelectedFile(null);
    setPreviewUrl(null);
    clearExtractionResults();
  }

  function resetEditorReview() {
    setEditorError(null);
    setConfirmReconcile(false);
    setReconciliationPreview(null);
    setEditorInvalidCount(0);
    setEditorRejectedSlots([]);
    setConfirmedOcrReview(false);
  }

  function openTimetableEditor() {
    if (!activeSemester) return;

    resetEditorReview();
    setEffectiveFrom(getDefaultEffectiveDate());

    setVersionLabel(
      visibleSlots.length === 0
        ? "Initial timetable"
        : "Updated timetable"
    );

    setDraftSlots(
      visibleSlots.length > 0
        ? visibleSlots.map((slot) => ({
            subjectName: slot.subjectNameSnapshot,
            dayOfWeek: slot.dayOfWeek,
            startTime: slot.startTime,
            endTime: slot.endTime,
            room: slot.room ?? "",
            classType: slot.classType,
            batchSection: slot.batchSection ?? "",
            color: slot.color,
          }))
        : [createEmptySlot()]
    );

    setEditorOpen(true);
  }

  function updateDraftSlot(
    index: number,
    changes: Partial<SlotCandidate>
  ) {
    setDraftSlots((previous) =>
      previous.map((slot, i) =>
        i === index
          ? { ...slot, ...changes }
          : slot
      )
    );

    setConfirmedOcrReview(false);
    setConfirmReconcile(false);
    setReconciliationPreview(null);
  }

  function removeDraftSlot(index: number) {
    setDraftSlots((previous) =>
      previous.filter((_, i) => i !== index)
    );

    setConfirmedOcrReview(false);
    setConfirmReconcile(false);
    setReconciliationPreview(null);
  }

  function addDraftSlot() {
    setDraftSlots((previous) => [
      ...previous,
      createEmptySlot(previous.length),
    ]);

    setConfirmedOcrReview(false);
    setConfirmReconcile(false);
    setReconciliationPreview(null);
  }

  async function saveTimetable(
    event: React.FormEvent
  ) {
    event.preventDefault();

    if (!activeSemester || saveInFlight.current) {
      return;
    }

    setEditorError(null);

    if (!isOnline) {
      setEditorError(
        "Saving or updating a timetable version requires an internet connection."
      );
      return;
    }

    if (needsOcrReview && !confirmedOcrReview) {
      setEditorError(
        "Review the extracted timetable and confirm that the missing or uncertain classes have been checked."
      );
      return;
    }

    if (draftSlots.length === 0) {
      setEditorError(
        "Add at least one class before saving."
      );
      return;
    }

    const invalidSlot = draftSlots.find(
      (slot) =>
        !slot.subjectName.trim() ||
        !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(
          slot.startTime
        ) ||
        !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(
          slot.endTime
        ) ||
        slot.endTime <= slot.startTime
    );

    if (invalidSlot) {
      setEditorError(
        `Check the subject and time range for ${
          invalidSlot.subjectName || "the incomplete class"
        }. The end time must be after the start time.`
      );
      return;
    }

    saveInFlight.current = true;
    setSaving(true);

    try {
      const res = await accountFetch(
        "/api/timetable",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            semesterId: activeSemester.id,
            effectiveFrom,
            label: versionLabel.trim() || undefined,

            // Save only application timetable fields.
            // OCR uncertainty metadata is not persisted.
            slots: draftSlots.map((slot) => ({
              subjectName: slot.subjectName.trim(),
              dayOfWeek: slot.dayOfWeek,
              startTime: slot.startTime,
              endTime: slot.endTime,
              room: slot.room?.trim() || null,
              classType: slot.classType,
              batchSection:
                slot.batchSection?.trim() || null,
              color: slot.color,
            })),

            confirmHistoricalReconciliation:
              confirmReconcile,
          }),
        }
      );

      const json = await res.json();

      if (
        res.status === 409 &&
        json.code ===
          "TIMETABLE_RECONCILIATION_REQUIRED"
      ) {
        setReconciliationPreview(json.details);
        setEditorError(json.error);
        return;
      }

      if (!res.ok) {
        setEditorError(
          json.error ?? "Failed to save timetable"
        );
        return;
      }

      await syncNow();

      if (json.version?.id) {
        setSelectedVersionId(json.version.id);
      }

      setEditorOpen(false);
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

  async function handleExtractImage() {
    const targetCourse = courseLabel.trim();

    if (extractInFlight.current) return;

    if (!selectedFile) {
      setImportError(
        "Please select a timetable image."
      );
      return;
    }

    if (!targetCourse) {
      setImportError(
        "Enter your exact course label, for example BCA-4."
      );
      return;
    }

    if (!isOnline) {
      setImportError(
        "Connect to the internet to extract your timetable."
      );
      return;
    }

    if (selectedFile.size > 5 * 1024 * 1024) {
      setImportError(
        "Image must be 5 MB or smaller."
      );
      return;
    }

    clearExtractionResults();

    extractInFlight.current = true;
    setExtracting(true);

    try {
      const formData = new FormData();

      formData.append("image", selectedFile);
      formData.append("courseLabel", targetCourse);

      const res = await accountFetch(
        "/api/timetable/import-image",
        {
          method: "POST",
          body: formData,
        }
      );

      const json = await res.json();

      if (!res.ok) {
        setImportError(
          json.message ??
            json.error ??
            "Timetable extraction failed."
        );
        return;
      }

      if (
        typeof json.courseLabel !== "string" ||
        !json.courseLabel.trim() ||
        !Array.isArray(json.slots) ||
        json.slots.length === 0
      ) {
        setImportError(
          "No valid course-specific timetable was returned."
        );
        return;
      }

      const mapped: ImportedSlot[] = json.slots.map(
        (
          slot: Omit<ImportedSlot, "color">,
          index: number
        ) => ({
          ...slot,
          color: COLORS[index % COLORS.length],
        })
      );

      const discarded = Number(
        json.discardedCount ?? 0
      );

      const rejected: RejectedOcrSlot[] =
        Array.isArray(json.rejectedSlots)
          ? json.rejectedSlots
          : [];

      const reportedInvalid = Number(
        json.invalidCount ?? 0
      );

      const invalid = Math.max(
        Number.isInteger(reportedInvalid) &&
          reportedInvalid >= 0
          ? reportedInvalid
          : 0,
        rejected.length
      );

      setExtractedSlots(mapped);
      setImportedCourseLabel(json.courseLabel);

      setBatchesDetected(
        Array.isArray(json.batchesDetected)
          ? json.batchesDetected
          : []
      );

      setSelectedBatch("");
      setInvalidCount(invalid);
      setRejectedSlots(rejected);

      setImportMessage(
        `Extracted ${mapped.length} valid classes for ${json.courseLabel}.` +
          (
            discarded > 0
              ? ` Excluded ${discarded} duplicate or non-matching entries.`
              : ""
          ) +
          (
            invalid > 0
              ? ` ${invalid} classes need manual correction.`
              : " Review all subjects and timings before saving."
          )
      );
    } catch (error) {
      setImportError(
        error instanceof Error
          ? error.message
          : "Failed to extract timetable image."
      );
    } finally {
      extractInFlight.current = false;
      setExtracting(false);
    }
  }

  function applyImportedSlotsToEditor() {
    if (
      !activeSemester ||
      extracting ||
      !importedCourseLabel
    ) {
      return;
    }

    if (filteredImportedSlots.length === 0) {
      setImportError(
        "No classes match the selected batch."
      );
      return;
    }

    resetEditorReview();

    setDraftSlots(
      filteredImportedSlots.map((slot) => ({
        subjectName: slot.subjectName,
        dayOfWeek: slot.dayOfWeek,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room ?? "",
        classType: slot.classType,
        batchSection: slot.batchSection ?? "",
        color: slot.color,
        uncertain: slot.uncertain,
        note: slot.note,
      }))
    );

    setEditorInvalidCount(invalidCount);
    setEditorRejectedSlots(rejectedSlots);

    setEffectiveFrom(getDefaultEffectiveDate());

    setVersionLabel(
      `${importedCourseLabel} — Imported timetable`
        .slice(0, 100)
    );

    closeImageImport();
    setEditorOpen(true);
  }

  return (
    <div className="space-y-5">

      {/* Page heading */}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Timetable
          </h1>

          <p className="text-sm text-slate-500 dark:text-slate-400">
            {activeSemester.name} · Updating from a
            new date preserves past attendance and
            timings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={openImageImport}
          >
            <ImageUp className="h-4 w-4" />
            Import Image
          </Button>

          <Button
            size="sm"
            onClick={openTimetableEditor}
          >
            <Plus className="h-4 w-4" />
            {visibleSlots.length === 0
              ? "Create Timetable"
              : "Update Timetable"}
          </Button>
        </div>
      </div>

      {/* Timetable version selector */}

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
                {formatReadableDate(
                  version.effectiveFrom
                )}{" "}
                ({version.label})
              </option>
            ))}
          </SelectInput>
        </div>
      )}

      {/* Empty timetable */}

      {visibleSlots.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <CalendarDays className="mx-auto h-10 w-10 text-indigo-600" />

            <h2 className="text-lg font-semibold">
              No weekly classes yet
            </h2>

            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Add your recurring weekly slots
              manually or import your course from
              a college timetable image.
            </p>

            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <Button
                variant="outline"
                onClick={openImageImport}
              >
                Import Image
              </Button>

              <Button onClick={openTimetableEditor}>
                Create Timetable
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>

          {/* Mobile day view */}

          <div className="md:hidden space-y-3">
            <div
              className="flex gap-1.5 overflow-x-auto pb-1"
              role="tablist"
              aria-label="Day of week"
            >
              {DAYS.map((day) => {
                const isOff =
                  activeSemester.weeklyOffDays.includes(
                    day.value
                  );

                const active =
                  selectedDay === day.value;

                return (
                  <button
                    key={day.value}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() =>
                      setSelectedDay(day.value)
                    }
                    className={`rounded-lg px-3 py-2 text-xs font-medium shrink-0 border transition-colors ${
                      active
                        ? "border-indigo-600 bg-indigo-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    }`}
                  >
                    {day.short}
                    {isOff ? " (Off)" : ""}
                  </button>
                );
              })}
            </div>

            <Card>
              <CardHeader>
                <CardTitle>
                  {DAYS.find(
                    (day) => day.value === selectedDay
                  )?.label}
                </CardTitle>
              </CardHeader>

              <CardContent className="space-y-2.5">
                {visibleSlots
                  .filter(
                    (slot) =>
                      slot.dayOfWeek === selectedDay
                  )
                  .sort((a, b) =>
                    a.startTime.localeCompare(
                      b.startTime
                    )
                  )
                  .map((slot) => (
                    <div
                      key={slot.id}
                      className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div
                        className="mt-1 h-8 w-1.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: slot.color,
                        }}
                      />

                      <div className="min-w-0">
                        <p className="font-semibold text-sm">
                          {slot.subjectNameSnapshot}
                        </p>

                        <p className="text-xs text-slate-500 mt-0.5">
                          {formatTimeDisplay(
                            slot.startTime,
                            timeFmt
                          )}{" "}
                          –{" "}
                          {formatTimeDisplay(
                            slot.endTime,
                            timeFmt
                          )}
                          {slot.room
                            ? ` · ${slot.room}`
                            : ""}
                        </p>

                        <p className="text-[11px] text-slate-400 capitalize mt-0.5">
                          {slot.classType}
                          {slot.batchSection
                            ? ` · ${slot.batchSection}`
                            : ""}
                        </p>
                      </div>
                    </div>
                  ))}

                {!visibleSlots.some(
                  (slot) =>
                    slot.dayOfWeek === selectedDay
                ) && (
                  <p className="text-sm text-slate-500 py-4 text-center">
                    No classes on this day.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Desktop week view */}

          <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {DAYS.map((day) => {
              const daySlots = visibleSlots
                .filter(
                  (slot) =>
                    slot.dayOfWeek === day.value
                )
                .sort((a, b) =>
                  a.startTime.localeCompare(
                    b.startTime
                  )
                );

              const isOff =
                activeSemester.weeklyOffDays.includes(
                  day.value
                );

              return (
                <Card
                  key={day.value}
                  className="flex flex-col"
                >
                  <CardHeader className="pb-2 border-b border-slate-100 dark:border-slate-800 flex flex-row items-center justify-between">
                    <CardTitle className="text-sm">
                      {day.label}
                    </CardTitle>

                    {isOff && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                        Weekly Off
                      </span>
                    )}
                  </CardHeader>

                  <CardContent className="pt-3 space-y-2.5 flex-1">
                    {daySlots.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4 text-center">
                        No classes
                      </p>
                    ) : (
                      daySlots.map((slot) => (
                        <div
                          key={slot.id}
                          className="rounded-lg border border-slate-200 p-2.5 text-xs space-y-1 dark:border-slate-800"
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{
                                backgroundColor: slot.color,
                              }}
                            />

                            <span className="font-semibold text-sm truncate">
                              {slot.subjectNameSnapshot}
                            </span>
                          </div>

                          <p className="text-slate-500">
                            {formatTimeDisplay(
                              slot.startTime,
                              timeFmt
                            )}{" "}
                            –{" "}
                            {formatTimeDisplay(
                              slot.endTime,
                              timeFmt
                            )}
                          </p>

                          <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-400">
                            <span className="capitalize">
                              {slot.classType}
                            </span>

                            {slot.room && (
                              <span>· {slot.room}</span>
                            )}

                            {slot.batchSection && (
                              <span>
                                · {slot.batchSection}
                              </span>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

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
            {visibleSlots.length === 0
              ? "Create Weekly Timetable"
              : "Update Weekly Timetable"}
          </DialogTitle>

          <DialogDescription>
            Specify the effective date so historical
            timetables and attendance records before
            that date remain untouched.
          </DialogDescription>

          <form
            onSubmit={saveTimetable}
            className="mt-4 space-y-4"
          >
            {editorError && (
              <Alert variant="error">
                {editorError}
              </Alert>
            )}

            <fieldset
              disabled={saving}
              className="space-y-4"
            >
              <RejectedSlotsWarning
                count={editorInvalidCount}
                slots={editorRejectedSlots}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel htmlFor="tt-eff-date">
                    From which date does this
                    timetable apply?
                  </FieldLabel>

                  <Input
                    id="tt-eff-date"
                    type="date"
                    required
                    min={activeSemester.startDate}
                    value={effectiveFrom}
                    onChange={(event) => {
                      setEffectiveFrom(
                        event.target.value
                      );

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
                      setVersionLabel(
                        event.target.value
                      )
                    }
                    placeholder="e.g. BCA-4 Timetable"
                  />
                </div>
              </div>

              {draftWarnings.length > 0 && (
                <Alert
                  variant="warning"
                  title="Schedule Warnings"
                >
                  <ul className="list-disc pl-4 space-y-1 text-xs">
                    {draftWarnings.map(
                      (warning, index) => (
                        <li key={index}>
                          {warning.message}
                        </li>
                      )
                    )}
                  </ul>
                </Alert>
              )}

              {reconciliationPreview && (
                <Alert
                  variant="warning"
                  title="Historical Reconciliation Required"
                >
                  <p className="mb-2 text-xs">
                    On or after {effectiveFrom}, there
                    are{" "}
                    <strong>
                      {
                        reconciliationPreview
                          .markedAttendanceCount
                      }
                    </strong>{" "}
                    already-marked attendance records
                    and{" "}
                    <strong>
                      {
                        reconciliationPreview
                          .extraClassesCount
                      }
                    </strong>{" "}
                    extra classes. Existing marked
                    attendance and extra classes will
                    be preserved.
                  </p>

                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmReconcile}
                      onChange={(event) =>
                        setConfirmReconcile(
                          event.target.checked
                        )
                      }
                    />

                    <span>
                      Confirm updating the schedule
                      from {effectiveFrom} while
                      preserving marked history.
                    </span>
                  </label>
                </Alert>
              )}

              {/* Editable class list */}

              <div className="space-y-3 max-h-[42vh] overflow-y-auto pr-1">
                {draftSlots.map((slot, index) => (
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
                        <FieldLabel>
                          Subject / class name
                        </FieldLabel>

                        <Input
                          required
                          maxLength={100}
                          value={slot.subjectName}
                          onChange={(event) =>
                            updateDraftSlot(index, {
                              subjectName:
                                event.target.value,
                            })
                          }
                          placeholder="Operating Systems"
                        />
                      </div>

                      <div>
                        <FieldLabel>Day</FieldLabel>

                        <SelectInput
                          value={slot.dayOfWeek}
                          onChange={(event) =>
                            updateDraftSlot(index, {
                              dayOfWeek: Number(
                                event.target.value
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

                      <div>
                        <FieldLabel>Type</FieldLabel>

                        <SelectInput
                          value={slot.classType}
                          onChange={(event) =>
                            updateDraftSlot(index, {
                              classType:
                                event.target.value as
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

                    <div className="grid gap-2.5 sm:grid-cols-5 items-end">

                      <div>
                        <FieldLabel>Start</FieldLabel>

                        <Input
                          type="time"
                          required
                          value={slot.startTime}
                          onChange={(event) =>
                            updateDraftSlot(index, {
                              startTime:
                                event.target.value,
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
                              endTime:
                                event.target.value,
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
                          placeholder="Room 101"
                        />
                      </div>

                      <div>
                        <FieldLabel>
                          Batch (opt.)
                        </FieldLabel>

                        <Input
                          maxLength={40}
                          value={slot.batchSection ?? ""}
                          onChange={(event) =>
                            updateDraftSlot(index, {
                              batchSection:
                                event.target.value,
                            })
                          }
                          placeholder="Batch A"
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

                        {draftSlots.length > 1 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label="Remove slot"
                            onClick={() =>
                              removeDraftSlot(index)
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

              {/* Required review for partial OCR results */}

              {needsOcrReview && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900/60 dark:bg-amber-950/30">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={confirmedOcrReview}
                      onChange={(event) =>
                        setConfirmedOcrReview(
                          event.target.checked
                        )
                      }
                    />

                    <span className="text-xs leading-relaxed">
                      I have compared the extracted
                      timetable with the original image,
                      checked the uncertain timings and
                      added or corrected the missing
                      classes as needed.
                    </span>
                  </label>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={addDraftSlot}
                >
                  <Plus className="h-4 w-4" />
                  Add Slot
                </Button>

                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() =>
                      setEditorOpen(false)
                    }
                  >
                    Cancel
                  </Button>

                  <Button
                    type="submit"
                    disabled={
                      saving ||
                      !isOnline ||
                      (
                        needsOcrReview &&
                        !confirmedOcrReview
                      )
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

      {/* Smart course-specific timetable import */}

      <Dialog
        open={importOpen}
        onOpenChange={(open) => {
          if (extractInFlight.current) return;

          if (open) {
            setImportOpen(true);
          } else {
            closeImageImport();
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            Smart Timetable Import
          </DialogTitle>

          <DialogDescription>
            Upload your complete college timetable.
            AI will extract only the selected course
            or division. Images are sent to the
            configured AI provider for processing.
            Extraction may consume API quota.
          </DialogDescription>

          <div className="mt-4 space-y-5">
            {importError && (
              <Alert variant="error">
                {importError}
              </Alert>
            )}

            {importMessage && (
              <Alert
                variant={
                  invalidCount > 0
                    ? "warning"
                    : "success"
                }
              >
                {importMessage}
              </Alert>
            )}

            {!isOnline && (
              <Alert variant="warning">
                Internet connectivity is required
                for AI timetable extraction.
              </Alert>
            )}

            {/* Course selection */}

            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3 dark:border-indigo-900/60 dark:bg-indigo-950/30">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-100 dark:bg-indigo-900/60">
                  <GraduationCap className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                </div>

                <div>
                  <p className="text-sm font-semibold">
                    Your course / division
                  </p>

                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Enter the exact column heading
                    printed on your timetable.
                  </p>
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="ocr-course-label">
                  Course label
                </FieldLabel>

                <Input
                  id="ocr-course-label"
                  placeholder="e.g. BCA-4"
                  value={courseLabel}
                  maxLength={80}
                  disabled={extracting}
                  autoComplete="off"
                  onChange={(event) => {
                    setCourseLabel(
                      event.target.value
                    );

                    clearExtractionResults();
                  }}
                  className="h-12 text-base font-semibold"
                />
              </div>

              {courseLabel.trim() && (
                <div className="flex items-center gap-2 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />

                  <span>
                    Extract only{" "}
                    {courseLabel.trim()} across
                    all available days.
                  </span>
                </div>
              )}

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Example: BCA-4 means the exact BCA-4
                column, not BCA-2, BCA-6 or any
                other course.
              </p>
            </div>

            {/* Image selection */}

            <div>
              <FieldLabel htmlFor="tt-image-file">
                Choose timetable image
                (PNG, JPEG, WEBP, max 5 MB)
              </FieldLabel>

              <Input
                id="tt-image-file"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={extracting}
                onChange={(event) => {
                  const file =
                    event.target.files?.[0] ?? null;

                  clearExtractionResults();

                  setSelectedFile(file);
                  setPreviewUrl(
                    file
                      ? URL.createObjectURL(file)
                      : null
                  );
                }}
              />
            </div>

            {previewUrl && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/50">

                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Selected timetable preview"
                  className="max-h-72 w-full object-contain rounded-lg"
                />

                {selectedFile && (
                  <p className="mt-2 text-center text-xs text-slate-500 break-all">
                    {selectedFile.name}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="lg"
                disabled={
                  !selectedFile ||
                  !courseLabel.trim() ||
                  extracting ||
                  !isOnline
                }
                onClick={() =>
                  void handleExtractImage()
                }
              >
                {extracting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Extracting {courseLabel.trim()}...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />

                    {courseLabel.trim()
                      ? `Extract ${courseLabel.trim()} Schedule`
                      : "Extract Schedule"}
                  </>
                )}
              </Button>

              <Button
                variant="outline"
                disabled={extracting}
                onClick={() => {
                  closeImageImport();
                  openTimetableEditor();
                }}
              >
                Enter Manually Instead
              </Button>
            </div>

            {extracting && (
              <div
                role="status"
                className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/30"
              >
                <div className="flex items-center gap-3">
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />

                  <div>
                    <p className="text-sm font-semibold">
                      Analyzing {courseLabel.trim()}
                    </p>

                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Reading your course column,
                      checking afternoon timings
                      and validating the weekly
                      schedule.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Extraction results */}

            {extractedSlots.length > 0 && (
              <div className="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-800">

                <div
                  className={`rounded-xl border p-4 ${
                    invalidCount > 0
                      ? "border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30"
                      : "border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/30"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {invalidCount > 0 ? (
                      <AlertTriangle className="h-7 w-7 shrink-0 text-amber-600 dark:text-amber-400" />
                    ) : (
                      <CheckCircle2 className="h-7 w-7 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}

                    <div>
                      <p className="text-base font-semibold">
                        {importedCourseLabel} Timetable
                      </p>

                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {filteredImportedSlots.length}{" "}
                        valid classes across{" "}
                        {
                          new Set(
                            filteredImportedSlots.map(
                              (slot) => slot.dayOfWeek
                            )
                          ).size
                        }{" "}
                        days
                      </p>
                    </div>
                  </div>
                </div>

                <RejectedSlotsWarning
                  count={invalidCount}
                  slots={rejectedSlots}
                />

                {/* Practical batch filter */}

                {batchesDetected.length > 0 && (
                  <div>
                    <FieldLabel htmlFor="batch-filter">
                      Practical batch (optional)
                    </FieldLabel>

                    <SelectInput
                      id="batch-filter"
                      value={selectedBatch}
                      onChange={(event) =>
                        setSelectedBatch(
                          event.target.value
                        )
                      }
                    >
                      <option value="">
                        All batches of {importedCourseLabel}
                      </option>

                      {batchesDetected.map((batch) => (
                        <option
                          key={batch}
                          value={batch}
                        >
                          {batch}
                        </option>
                      ))}
                    </SelectInput>

                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      Common classes without a batch
                      label remain included. Verify
                      that these apply to your batch.
                    </p>
                  </div>
                )}

                <Alert variant="info">
                  Compare this schedule with your
                  original image. Verify all afternoon
                  timings and lab sessions.
                  No classes have been saved yet.
                </Alert>

                {/* Day-wise extracted schedule */}

                <div className="max-h-[42vh] overflow-y-auto space-y-4 pr-1">
                  {DAYS.map((day) => {
                    const daySlots =
                      filteredImportedSlots
                        .filter(
                          (slot) =>
                            slot.dayOfWeek === day.value
                        )
                        .sort((a, b) =>
                          a.startTime.localeCompare(
                            b.startTime
                          )
                        );

                    return (
                      <div
                        key={day.value}
                        className="rounded-xl border border-slate-200 overflow-hidden dark:border-slate-800"
                      >
                        <div className="flex items-center justify-between bg-slate-100 px-3 py-2.5 dark:bg-slate-800/70">
                          <p className="text-sm font-semibold">
                            {day.label}
                          </p>

                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {daySlots.length} classes
                          </span>
                        </div>

                        <div className="p-2 space-y-2">
                          {daySlots.length === 0 ? (
                            <p className="py-3 text-center text-xs text-slate-400">
                              No extracted classes
                            </p>
                          ) : (
                            daySlots.map(
                              (slot, index) => (
                                <div
                                  key={index}
                                  className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                                >
                                  <span
                                    className="h-9 w-1.5 shrink-0 rounded-full"
                                    style={{
                                      backgroundColor:
                                        slot.color,
                                    }}
                                  />

                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold break-words">
                                      {slot.subjectName}
                                    </p>

                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                      {formatTimeDisplay(
                                        slot.startTime,
                                        timeFmt
                                      )}{" "}
                                      –{" "}
                                      {formatTimeDisplay(
                                        slot.endTime,
                                        timeFmt
                                      )}
                                    </p>

                                    <p className="text-xs text-slate-400 capitalize mt-1">
                                      {slot.classType}

                                      {slot.room
                                        ? ` · ${slot.room}`
                                        : ""}

                                      {slot.batchSection
                                        ? ` · ${slot.batchSection}`
                                        : ""}
                                    </p>

                                    {slot.note && (
                                      <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                                        {slot.note}
                                      </p>
                                    )}
                                  </div>

                                  {slot.uncertain && (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-400">
                                      <AlertTriangle className="h-3 w-3" />
                                      Review
                                    </span>
                                  )}
                                </div>
                              )
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <Button
                  size="lg"
                  className="w-full"
                  disabled={
                    extracting ||
                    filteredImportedSlots.length === 0
                  }
                  onClick={applyImportedSlotsToEditor}
                >
                  <CheckCircle2 className="h-4 w-4" />

                  Review &amp; Edit{" "}
                  {importedCourseLabel} Schedule
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}