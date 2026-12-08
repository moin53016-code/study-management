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
import { analyzeTimetableSlots, type SlotCandidate } from "@/features/timetable/validation";
import { formatReadableDate, formatTimeDisplay } from "@/lib/dates/timezone";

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

export default function TimetablePage() {
  const {
    profile,
    activeSemester,
    timetableVersions,
    weeklySlots,
    syncNow,
    isOnline,
  } = useAppData();

  const timeFmt = profile?.timeFormat ?? "12h";
  const [selectedDay, setSelectedDay] = React.useState<number>(() => {
    const d = new Date().getDay();
    return d;
  });
  const [selectedVersionId, setSelectedVersionId] = React.useState<string>("");

  // Editor State
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [effectiveFrom, setEffectiveFrom] = React.useState("");
  const [versionLabel, setVersionLabel] = React.useState("");
  const [draftSlots, setDraftSlots] = React.useState<SlotCandidate[]>([]);
  const [reconciliationPreview, setReconciliationPreview] = React.useState<{
    markedAttendanceCount: number;
    extraClassesCount: number;
    scheduledRegularCount: number;
  } | null>(null);
  const [confirmReconcile, setConfirmReconcile] = React.useState(false);
  const [editorError, setEditorError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  // Image Import State
  const [importOpen, setImportOpen] = React.useState(false);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [extracting, setExtracting] = React.useState(false);
  const [importMessage, setImportMessage] = React.useState<string | null>(null);
  const [importError, setImportError] = React.useState<string | null>(null);
  const [extractedSlots, setExtractedSlots] = React.useState<
    Array<SlotCandidate & { uncertain?: boolean; note?: string | null }>
  >([]);
  const [batchesDetected, setBatchesDetected] = React.useState<string[]>([]);
  const [selectedBatch, setSelectedBatch] = React.useState<string>("ALL");

  React.useEffect(() => {
    if (timetableVersions.length > 0 && !selectedVersionId) {
      setSelectedVersionId(timetableVersions[0].id);
    }
  }, [timetableVersions, selectedVersionId]);

  if (!activeSemester) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Timetable</h1>
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <CalendarDays className="mx-auto h-9 w-9 text-indigo-600" />
            <p className="font-medium">No active semester</p>
            <p className="text-sm text-slate-500">
              Start a semester before creating a weekly timetable.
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
    timetableVersions.find((v) => v.id === selectedVersionId) ??
    timetableVersions[0] ??
    null;

  const visibleSlots = activeVersion
    ? weeklySlots.filter((s) => s.timetableVersionId === activeVersion.id)
    : [];

  const draftWarnings = analyzeTimetableSlots(draftSlots);

  function openTimetableEditor() {
    if (!activeSemester) return;
    setEditorError(null);
    setConfirmReconcile(false);
    setReconciliationPreview(null);
    const defaultDate =
      visibleSlots.length === 0
        ? activeSemester.startDate
        : new Date().toISOString().slice(0, 10);
    setEffectiveFrom(
      defaultDate < activeSemester.startDate
        ? activeSemester.startDate
        : defaultDate
    );
    setVersionLabel(
      visibleSlots.length === 0 ? "Initial timetable" : "Updated timetable"
    );
    setDraftSlots(
      visibleSlots.length > 0
        ? visibleSlots.map((s) => ({
            subjectName: s.subjectNameSnapshot,
            dayOfWeek: s.dayOfWeek,
            startTime: s.startTime,
            endTime: s.endTime,
            room: s.room ?? "",
            classType: s.classType,
            batchSection: s.batchSection ?? "",
            color: s.color,
          }))
        : [
            {
              subjectName: "",
              dayOfWeek: 1,
              startTime: "09:00",
              endTime: "10:00",
              room: "",
              classType: "theory",
              batchSection: "",
              color: COLORS[0],
            },
          ]
    );
    setEditorOpen(true);
  }

  async function saveTimetable(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSemester) return;
    setEditorError(null);
    if (!isOnline) {
      setEditorError(
        "Saving or updating a timetable version requires an internet connection so historical snapshots and reminders reconcile cleanly."
      );
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/timetable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          semesterId: activeSemester.id,
          effectiveFrom,
          label: versionLabel.trim() || undefined,
          slots: draftSlots.map((s) => ({
            ...s,
            room: s.room?.trim() || null,
            batchSection: s.batchSection?.trim() || null,
          })),
          confirmHistoricalReconciliation: confirmReconcile,
        }),
      });
      const json = await res.json();
      if (res.status === 409 && json.code === "TIMETABLE_RECONCILIATION_REQUIRED") {
        setReconciliationPreview(json.details);
        setEditorError(json.error);
        return;
      }
      if (!res.ok) {
        setEditorError(json.error ?? "Failed to save timetable");
        return;
      }
      await syncNow();
      if (json.version?.id) {
        setSelectedVersionId(json.version.id);
      }
      setEditorOpen(false);
    } catch (err) {
      setEditorError(
        err instanceof Error ? err.message : "Failed to save timetable"
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleExtractImage() {
    if (!selectedFile) return;
    setExtracting(true);
    setImportError(null);
    setImportMessage(null);
    try {
      const fd = new FormData();
      fd.append("image", selectedFile);
      const res = await fetch("/api/timetable/import-image", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setImportError(json.message ?? json.error ?? "OCR extraction failed.");
        return;
      }
      const mapped = (json.slots ?? []).map(
        (
          s: SlotCandidate & { uncertain?: boolean; note?: string | null },
          idx: number
        ) => ({
          ...s,
          color: COLORS[idx % COLORS.length],
        })
      );
      setExtractedSlots(mapped);
      setBatchesDetected(json.batchesDetected ?? []);
      setSelectedBatch("ALL");
      setImportMessage(
        `Extracted ${mapped.length} slot${mapped.length === 1 ? "" : "s"} via ${json.provider}. Review and edit before importing.`
      );
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Failed to extract image"
      );
    } finally {
      setExtracting(false);
    }
  }

  function applyImportedSlotsToEditor() {
    if (!activeSemester) return;
    const filtered =
      selectedBatch === "ALL"
        ? extractedSlots
        : extractedSlots.filter(
            (s) =>
              !s.batchSection ||
              s.batchSection.trim().toLowerCase() ===
                selectedBatch.toLowerCase()
          );
    setDraftSlots(
      filtered.map((s) => ({
        subjectName: s.subjectName,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        room: s.room ?? "",
        classType: s.classType,
        batchSection: s.batchSection ?? "",
        color: s.color,
      }))
    );
    setEffectiveFrom(activeSemester.startDate);
    setVersionLabel("Imported timetable");
    setConfirmReconcile(false);
    setReconciliationPreview(null);
    setImportOpen(false);
    setEditorOpen(true);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Timetable</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {activeSemester.name} · Updating from a new date preserves past
            attendance and timings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setImportOpen(true);
              setImportError(null);
              setImportMessage(null);
            }}
          >
            <ImageUp className="h-4 w-4" />
            Import Image
          </Button>
          <Button size="sm" onClick={openTimetableEditor}>
            <Plus className="h-4 w-4" />
            {visibleSlots.length === 0 ? "Create Timetable" : "Update Timetable"}
          </Button>
        </div>
      </div>

      {/* Timetable Version Selector */}
      {timetableVersions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Layers className="h-3.5 w-3.5" />
            Timetable Version:
          </span>
          <SelectInput
            aria-label="Select timetable version"
            value={activeVersion?.id ?? ""}
            onChange={(e) => setSelectedVersionId(e.target.value)}
            className="w-auto h-9 text-xs"
          >
            {timetableVersions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.versionNumber} · Effective{" "}
                {formatReadableDate(v.effectiveFrom)} ({v.label})
              </option>
            ))}
          </SelectInput>
        </div>
      )}

      {visibleSlots.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <CalendarDays className="mx-auto h-10 w-10 text-indigo-600" />
            <h2 className="text-lg font-semibold">No weekly classes yet</h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Add your recurring weekly slots manually or import from a
              timetable screenshot. You will choose the exact date from which
              the schedule applies.
            </p>
            <div className="flex justify-center gap-2 pt-1">
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                Import Image
              </Button>
              <Button onClick={openTimetableEditor}>Create Timetable</Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Narrow Screen Day Agenda View */}
          <div className="md:hidden space-y-3">
            <div
              className="flex gap-1.5 overflow-x-auto pb-1"
              role="tablist"
              aria-label="Day of week"
            >
              {DAYS.map((d) => {
                const isOff = activeSemester.weeklyOffDays.includes(d.value);
                const active = selectedDay === d.value;
                return (
                  <button
                    key={d.value}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => setSelectedDay(d.value)}
                    className={`rounded-lg px-3 py-2 text-xs font-medium shrink-0 border transition-colors ${
                      active
                        ? "border-indigo-600 bg-indigo-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    }`}
                  >
                    {d.short}
                    {isOff ? " (Off)" : ""}
                  </button>
                );
              })}
            </div>

            <Card>
              <CardHeader>
                <CardTitle>
                  {DAYS.find((d) => d.value === selectedDay)?.label}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {visibleSlots
                  .filter((s) => s.dayOfWeek === selectedDay)
                  .sort((a, b) => a.startTime.localeCompare(b.startTime))
                  .map((slot) => (
                    <div
                      key={slot.id}
                      className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div
                        className="mt-1 h-8 w-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: slot.color }}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-sm">
                          {slot.subjectNameSnapshot}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {formatTimeDisplay(slot.startTime, timeFmt)} –{" "}
                          {formatTimeDisplay(slot.endTime, timeFmt)}
                          {slot.room ? ` · ${slot.room}` : ""}
                        </p>
                        <p className="text-[11px] text-slate-400 capitalize mt-0.5">
                          {slot.classType}
                          {slot.batchSection ? ` · ${slot.batchSection}` : ""}
                        </p>
                      </div>
                    </div>
                  ))}
                {visibleSlots.filter((s) => s.dayOfWeek === selectedDay)
                  .length === 0 && (
                  <p className="text-sm text-slate-500 py-4 text-center">
                    No classes on this day.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Wide Screen Week Grid */}
          <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {DAYS.map((day) => {
              const daySlots = visibleSlots
                .filter((s) => s.dayOfWeek === day.value)
                .sort((a, b) => a.startTime.localeCompare(b.startTime));
              const isOff = activeSemester.weeklyOffDays.includes(day.value);

              return (
                <Card key={day.value} className="flex flex-col">
                  <CardHeader className="pb-2 border-b border-slate-100 dark:border-slate-800 flex flex-row items-center justify-between">
                    <CardTitle className="text-sm">{day.label}</CardTitle>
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
                              style={{ backgroundColor: slot.color }}
                            />
                            <span className="font-semibold text-sm truncate">
                              {slot.subjectNameSnapshot}
                            </span>
                          </div>
                          <p className="text-slate-500">
                            {formatTimeDisplay(slot.startTime, timeFmt)} –{" "}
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
                      ))
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* Manual / Update Timetable Version Modal */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-w-3xl">
          <DialogTitle>
            {visibleSlots.length === 0
              ? "Create Weekly Timetable"
              : "Update Weekly Timetable"}
          </DialogTitle>
          <DialogDescription>
            Specify the effective date so historical timetables and attendance
            records before that date remain untouched.
          </DialogDescription>

          <form onSubmit={saveTimetable} className="mt-4 space-y-4">
            {editorError && <Alert variant="error">{editorError}</Alert>}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="tt-eff-date">
                  From which date does this timetable apply?
                </FieldLabel>
                <Input
                  id="tt-eff-date"
                  type="date"
                  required
                  min={activeSemester.startDate}
                  value={effectiveFrom}
                  onChange={(e) => {
                    setEffectiveFrom(e.target.value);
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
                  onChange={(e) => setVersionLabel(e.target.value)}
                  placeholder="e.g. Revised Lab Timings"
                />
              </div>
            </div>

            {draftWarnings.length > 0 && (
              <Alert variant="warning" title="Schedule Warnings">
                <ul className="list-disc pl-4 space-y-1 text-xs">
                  {draftWarnings.map((w, i) => (
                    <li key={i}>{w.message}</li>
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
                  <strong>{reconciliationPreview.markedAttendanceCount}</strong>{" "}
                  already-marked attendance record(s) and{" "}
                  <strong>{reconciliationPreview.extraClassesCount}</strong>{" "}
                  extra class(es). Existing marked attendance and extra classes
                  will be preserved.
                </p>
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmReconcile}
                    onChange={(e) => setConfirmReconcile(e.target.checked)}
                  />
                  <span>
                    Confirm updating future schedule from {effectiveFrom} while
                    preserving marked history
                  </span>
                </label>
              </Alert>
            )}

            <div className="space-y-3 max-h-[42vh] overflow-y-auto pr-1">
              {draftSlots.map((slot, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-200 p-3 space-y-2.5 dark:border-slate-800"
                >
                  <div className="grid gap-2.5 sm:grid-cols-4">
                    <div className="sm:col-span-2">
                      <FieldLabel>Subject / class name</FieldLabel>
                      <Input
                        required
                        value={slot.subjectName}
                        onChange={(e) =>
                          setDraftSlots((prev) =>
                            prev.map((s, i) =>
                              i === idx
                                ? { ...s, subjectName: e.target.value }
                                : s
                            )
                          )
                        }
                        placeholder="Operating Systems"
                      />
                    </div>
                    <div>
                      <FieldLabel>Day</FieldLabel>
                      <SelectInput
                        value={slot.dayOfWeek}
                        onChange={(e) =>
                          setDraftSlots((prev) =>
                            prev.map((s, i) =>
                              i === idx
                                ? { ...s, dayOfWeek: Number(e.target.value) }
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
                    <div>
                      <FieldLabel>Type</FieldLabel>
                      <SelectInput
                        value={slot.classType}
                        onChange={(e) =>
                          setDraftSlots((prev) =>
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
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-5 items-end">
                    <div>
                      <FieldLabel>Start</FieldLabel>
                      <Input
                        type="time"
                        required
                        value={slot.startTime}
                        onChange={(e) =>
                          setDraftSlots((prev) =>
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
                          setDraftSlots((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, endTime: e.target.value } : s
                            )
                          )
                        }
                      />
                    </div>
                    <div>
                      <FieldLabel>Room</FieldLabel>
                      <Input
                        value={slot.room ?? ""}
                        onChange={(e) =>
                          setDraftSlots((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, room: e.target.value } : s
                            )
                          )
                        }
                        placeholder="Room 101"
                      />
                    </div>
                    <div>
                      <FieldLabel>Batch (opt.)</FieldLabel>
                      <Input
                        value={slot.batchSection ?? ""}
                        onChange={(e) =>
                          setDraftSlots((prev) =>
                            prev.map((s, i) =>
                              i === idx
                                ? { ...s, batchSection: e.target.value }
                                : s
                            )
                          )
                        }
                        placeholder="Batch A"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <input
                        aria-label="Class color"
                        type="color"
                        value={slot.color}
                        onChange={(e) =>
                          setDraftSlots((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, color: e.target.value } : s
                            )
                          )
                        }
                        className="h-9 w-11 cursor-pointer rounded border border-slate-200 bg-transparent"
                      />
                      {draftSlots.length > 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label="Remove slot"
                          onClick={() =>
                            setDraftSlots((prev) =>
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

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setDraftSlots((prev) => [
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
                Add Slot
              </Button>

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => setEditorOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Save Timetable Version"}
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Timetable Image Import Modal */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogTitle>Import Timetable from Image</DialogTitle>
          <DialogDescription>
            Upload a timetable screenshot for structured extraction. Uploaded
            images are processed temporarily in memory and not stored. OCR/AI
            extraction requires a configured server provider and is not
            guaranteed to be free or unlimited.
          </DialogDescription>

          <div className="mt-4 space-y-4">
            {importError && <Alert variant="error">{importError}</Alert>}
            {importMessage && <Alert variant="success">{importMessage}</Alert>}

            <div>
              <FieldLabel htmlFor="tt-image-file">
                Choose timetable image (PNG, JPEG, WEBP, max 5 MB)
              </FieldLabel>
              <Input
                id="tt-image-file"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                  setExtractedSlots([]);
                  setImportError(null);
                  setImportMessage(null);
                  if (file) {
                    setPreviewUrl(URL.createObjectURL(file));
                  } else {
                    setPreviewUrl(null);
                  }
                }}
              />
            </div>

            {previewUrl && (
              <div className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Selected timetable preview"
                  className="max-h-56 w-full object-contain rounded"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                disabled={!selectedFile || extracting}
                onClick={() => void handleExtractImage()}
              >
                {extracting ? "Extracting slots..." : "Extract Schedule"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setImportOpen(false);
                  openTimetableEditor();
                }}
              >
                Enter Manually Instead
              </Button>
            </div>

            {extractedSlots.length > 0 && (
              <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                {batchesDetected.length > 0 && (
                  <div>
                    <FieldLabel htmlFor="batch-filter">
                      Filter by detected batch / section (do not merge different
                      batches blindly)
                    </FieldLabel>
                    <SelectInput
                      id="batch-filter"
                      value={selectedBatch}
                      onChange={(e) => setSelectedBatch(e.target.value)}
                    >
                      <option value="ALL">All extracted slots</option>
                      {batchesDetected.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </SelectInput>
                  </div>
                )}

                <div className="max-h-48 overflow-y-auto space-y-2">
                  {extractedSlots.map((s, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-800"
                    >
                      <div>
                        <p className="font-semibold">
                          {s.subjectName}{" "}
                          <span className="font-normal text-slate-500">
                            ({s.classType})
                          </span>
                        </p>
                        <p className="text-slate-500">
                          {DAYS.find((d) => d.value === s.dayOfWeek)?.label} ·{" "}
                          {s.startTime}–{s.endTime}
                          {s.room ? ` · ${s.room}` : ""}
                          {s.batchSection ? ` · ${s.batchSection}` : ""}
                        </p>
                      </div>
                      {s.uncertain && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-amber-800">
                          <AlertTriangle className="h-3 w-3" />
                          Review
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                <Button onClick={applyImportedSlotsToEditor}>
                  Review &amp; Edit Before Saving
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
