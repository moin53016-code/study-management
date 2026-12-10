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

const MAX_SELECTED_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_REQUEST_IMAGE_BYTES = 3 * 1024 * 1024;

async function prepareAiImage(file: File): Promise<File> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Choose a PNG, JPEG or WEBP image.");
  }
  if (!file.size || file.size > MAX_SELECTED_IMAGE_BYTES) {
    throw new Error("Choose a non-empty image up to 20 MB.");
  }
  if (file.size <= MAX_REQUEST_IMAGE_BYTES) return file;
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not prepare image.");
    const initialScale = Math.min(1, 4200 / Math.max(bitmap.width, bitmap.height), Math.sqrt(8_000_000 / (bitmap.width * bitmap.height)));
    for (const factor of [1, 0.85, 0.7, 0.55]) {
      canvas.width = Math.max(1, Math.floor(bitmap.width * initialScale * factor));
      canvas.height = Math.max(1, Math.floor(bitmap.height * initialScale * factor));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.92, 0.82, 0.72]) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= MAX_REQUEST_IMAGE_BYTES) return new File([blob], "timetable.jpg", { type: "image/jpeg" });
      }
    }
    throw new Error("Could not compress the image below 3 MB. Try cropping the photo.");
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

const DAYS = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
];

type CropPoint = { x: number; y: number };

async function isolateCourseColumns(file: File, points: CropPoint[]): Promise<File> {
  if (points.length !== 24) throw new Error("Select TIME and course columns for all six days.");
  if (!file.size || file.size > MAX_SELECTED_IMAGE_BYTES) throw new Error("Choose an image up to 20 MB.");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    const rect = (a: CropPoint, b: CropPoint) => ({
      x: Math.round(a.x * bitmap.width), y: Math.round(a.y * bitmap.height),
      w: Math.round((b.x-a.x)*bitmap.width), h: Math.round((b.y-a.y)*bitmap.height),
    });
    const pairs = DAYS.map((day,i) => {
      const time=rect(points[i*4],points[i*4+1]), course=rect(points[i*4+2],points[i*4+3]);
      if ([time,course].some(v=>v.w<12||v.h<30||v.x<0||v.y<0||v.x+v.w>bitmap.width||v.y+v.h>bitmap.height) ||
          time.x+time.w>course.x ||
          Math.abs(time.h-course.h)>Math.max(time.h,course.h)*0.15 ||
          Math.abs(time.y-course.y)>Math.max(time.h,course.h)*0.15) {
        throw new Error(day.label+": select non-overlapping TIME and course columns from header to last row.");
      }
      return {day,time,course};
    });
    for(let i=1;i<pairs.length;i++) {
      if(pairs[i].time.y < pairs[i-1].time.y+pairs[i-1].time.h ||
         pairs[i].course.y < pairs[i-1].course.y+pairs[i-1].course.h) throw new Error("Daily selections overlap or are out of order.");
    }
    const maxWidth=Math.max(...pairs.map(v=>v.time.w+v.course.w));
    const span=(v:typeof pairs[number])=>Math.max(v.time.y+v.time.h,v.course.y+v.course.h)-Math.min(v.time.y,v.course.y);
    const totalHeight=pairs.reduce((n,v)=>n+span(v),0);
    const scale=Math.min(2, 1200/maxWidth, 3900/totalHeight);
    const gap=12, titleHeight=28;
    canvas.width=Math.ceil(maxWidth*scale)+gap*3;
    canvas.height=pairs.reduce((n,v)=>n+Math.ceil(span(v)*scale)+titleHeight+gap, gap);
    const ctx=canvas.getContext("2d");
    if(!ctx) throw new Error("Could not isolate columns.");
    ctx.fillStyle="#fff"; ctx.fillRect(0,0,canvas.width,canvas.height);
    let y=gap;
    for(const {day,time,course} of pairs) {
      ctx.fillStyle="#000";ctx.font="bold 18px sans-serif";ctx.fillText(day.label,gap,y+20);
      y+=titleHeight;
      const top=Math.min(time.y,course.y);
      const height=Math.ceil(span({day,time,course})*scale);
      // Preserve original pixels inside each selected column; no adjacent column is drawn.
      ctx.drawImage(bitmap,time.x,time.y,time.w,time.h,gap,y+(time.y-top)*scale,Math.ceil(time.w*scale),Math.ceil(time.h*scale));
      ctx.drawImage(bitmap,course.x,course.y,course.w,course.h,gap*2+Math.ceil(time.w*scale),y+(course.y-top)*scale,Math.ceil(course.w*scale),Math.ceil(course.h*scale));
      y+=height+gap;
    }
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
    if(!blob) throw new Error("Could not create isolated timetable image.");
    return await prepareAiImage(new File([blob],"isolated-timetable.png",{type:"image/png"}));
  } finally { bitmap.close();canvas.width=canvas.height=0; }
}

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

  // Image import

  const [importOpen, setImportOpen] = React.useState(false);

  const [previewUrl, setPreviewUrl] =
    React.useState<string | null>(null);

  const [selectedFile, setSelectedFile] =
    React.useState<File | null>(null);

  const [courseLabel, setCourseLabel] = React.useState("");
  const [cropPoints,setCropPoints]=React.useState<CropPoint[]>([]);
  const [isolatedFile,setIsolatedFile]=React.useState<File|null>(null);
  const [isolatedUrl,setIsolatedUrl]=React.useState<string|null>(null);
  const [cropConfirmed,setCropConfirmed]=React.useState(false);
  const [preparingCrop,setPreparingCrop]=React.useState(false);
  React.useEffect(()=>()=>{if(isolatedUrl)URL.revokeObjectURL(isolatedUrl);},[isolatedUrl]);
  function resetCrop(points:CropPoint[]=[]){
    setCropPoints(points);setIsolatedFile(null);setIsolatedUrl(null);setCropConfirmed(false);
  }
  async function prepareCrop(){
    if(!selectedFile||preparingCrop)return;
    setPreparingCrop(true);setImportError(null);
    try{const file=await isolateCourseColumns(selectedFile,cropPoints);setIsolatedFile(file);setIsolatedUrl(URL.createObjectURL(file));setCropConfirmed(false); }
    catch(error){setImportError(error instanceof Error?error.message:"Could not isolate columns.");}
    finally{setPreparingCrop(false);}
  }

  const [importedCourseLabel, setImportedCourseLabel] =
    React.useState("");

  const [extracting, setExtracting] = React.useState(false);

  const [importMessage, setImportMessage] =
    React.useState<string | null>(null);

  const [importError, setImportError] =
    React.useState<string | null>(null);

  const [extractedSlots, setExtractedSlots] =
    React.useState<ImportedSlot[]>([]);

  const [batchesDetected, setBatchesDetected] =
    React.useState<string[]>([]);

  const [selectedBatch, setSelectedBatch] = React.useState("");

  const [invalidCount, setInvalidCount] = React.useState(0);

  const [rejectedSlots, setRejectedSlots] =
    React.useState<RejectedOcrSlot[]>([]);

  const extractInFlight = React.useRef(false);

  React.useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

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

  const filteredImportedSlots = extractedSlots.filter(
    (slot) =>
      isTeachingDay(slot.dayOfWeek) &&
      (
        selectedBatch === "" ||
        !slot.batchSection ||
        slot.batchSection.trim().toLowerCase() ===
          selectedBatch.toLowerCase()
      )
  );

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
    resetCrop();

    setCourseLabel(
      (previous) => previous || profile?.course?.trim() || ""
    );

    setImportOpen(true);
  }

  function closeImageImport() {
    if (extractInFlight.current) return;

    setImportOpen(false);
    setSelectedFile(null);
    setPreviewUrl(null);
    resetCrop();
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

  async function handleExtractImage() {
    const targetCourse = courseLabel.trim();

    if (extractInFlight.current) return;

    if (!selectedFile) {
      setImportError("Please select a timetable image.");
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

    if (selectedFile.size > MAX_SELECTED_IMAGE_BYTES) {
      setImportError("Image must be 20 MB or smaller.");
      return;
    }

    if(!isolatedFile || !cropConfirmed){
      setImportError("Preview and confirm the isolated TIME and course columns before extraction.");
      return;
    }
    clearExtractionResults();
    extractInFlight.current = true;
    setExtracting(true);

    try {
      const formData = new FormData();

      formData.append("image", isolatedFile);
      formData.append("courseLabel", targetCourse);

      const res = await accountFetch(
        "/api/timetable/import-image",
        {
          method: "POST",
          body: formData,
        }
      );

      const json = await res.json().catch(() => ({ error: res.status === 413 ? "Image request is too large. Try a smaller image." : "Timetable extraction returned an invalid response." }));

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

      const allMapped: ImportedSlot[] = json.slots.map(
        (
          slot: Omit<ImportedSlot, "color">,
          index: number
        ) => ({
          ...slot,
          uncertain: true,
          color: COLORS[index % COLORS.length],
        })
      );

      // The import interface accepts Monday-Saturday only.
      // Newly extracted non-teaching-day entries are excluded.
      const mapped = allMapped.filter(
        (slot) => isTeachingDay(slot.dayOfWeek)
      );

      const ignoredDayCount = allMapped.length - mapped.length;

      if (mapped.length === 0) {
        setImportError(
          "No Monday-Saturday classes were found for this course."
        );
        return;
      }

      const allRejected: RejectedOcrSlot[] =
        Array.isArray(json.rejectedSlots)
          ? json.rejectedSlots
          : [];

      const rejected = allRejected.filter(
        (slot) =>
          slot.dayOfWeek === null ||
          isTeachingDay(slot.dayOfWeek)
      );

      const hiddenRejectedCount =
        allRejected.length - rejected.length;

      const reportedInvalid = Number(json.invalidCount ?? 0);

      const invalid = Math.max(
        Number.isInteger(reportedInvalid) &&
          reportedInvalid >= 0
          ? reportedInvalid - hiddenRejectedCount
          : 0,
        rejected.length,
        0
      );

      const discarded = Number(json.discardedCount ?? 0);

      const detectedBatches = Array.from(
        new Set(
          mapped
            .map((slot) => slot.batchSection?.trim() ?? "")
            .filter(Boolean)
        )
      );

      setExtractedSlots(mapped);
      setImportedCourseLabel(json.courseLabel);
      setBatchesDetected(detectedBatches);
      setSelectedBatch("");
      setInvalidCount(invalid);
      setRejectedSlots(rejected);

      setImportMessage(
        `Extracted ${mapped.length} valid classes for ${json.courseLabel}.` +
          (discarded > 0
            ? ` Excluded ${discarded} duplicate or non-matching entries.`
            : "") +
          (ignoredDayCount + hiddenRejectedCount > 0
            ? ` Excluded ${
                ignoredDayCount + hiddenRejectedCount
              } entries outside the teaching days.`
            : "") +
          (invalid > 0
            ? ` ${invalid} classes need manual correction.`
            : " Review subjects and timings before saving.")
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
      setImportError("No classes match the selected batch.");
      return;
    }

    resetEditorReview();

    const imported = filteredImportedSlots.map((slot) => ({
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
    }));

    // Image import replaces the entire weekly template.
    setEditorDay(null);

    setDraftSlots(imported);

    setEditorInvalidCount(invalidCount);
    setEditorRejectedSlots(rejectedSlots);

    setEffectiveFrom(getDefaultEffectiveDate());

    setVersionLabel(
      `${importedCourseLabel} — Imported timetable`.slice(0, 100)
    );

    closeImageImport();
    setEditorOpen(true);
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
            variant="outline"
            size="sm"
            onClick={openImageImport}
          >
            <ImageUp className="h-4 w-4" />
            Import Image
          </Button>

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

      {/* Smart timetable import */}

      <Dialog
        open={importOpen}
        onOpenChange={(open) => {
          if (extractInFlight.current || preparingCrop) return;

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
            Upload a college timetable and extract your course
            schedule. Images are sent to the configured AI provider
            and extraction may consume API quota.
          </DialogDescription>

          <div className="mt-4 space-y-4">
            {importError && (
              <Alert variant="error">{importError}</Alert>
            )}

            {importMessage && (
              <Alert
                variant={invalidCount > 0 ? "warning" : "success"}
              >
                {importMessage}
              </Alert>
            )}

            {!isOnline && (
              <Alert variant="warning">
                Internet connectivity is required for AI extraction.
              </Alert>
            )}

            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-3 dark:border-indigo-900/60 dark:bg-indigo-950/30">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-100 dark:bg-indigo-900/60">
                  <GraduationCap className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                </div>

                <div>
                  <p className="text-sm font-semibold">
                    Your course / division
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Enter the exact column heading.
                  </p>
                </div>
              </div>

              <Input
                id="ocr-course-label"
                aria-label="Course label"
                placeholder="e.g. BCA-4"
                value={courseLabel}
                maxLength={80}
                disabled={extracting || preparingCrop}
                autoComplete="off"
                onChange={(event) => {
                  setCourseLabel(event.target.value);
                  resetCrop();
                  clearExtractionResults();
                }}
                className="h-11 text-base font-semibold"
              />

              {courseLabel.trim() && (
                <div className="flex items-center gap-2 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />

                  <span>
                    Extract only {courseLabel.trim()} · Monday-Saturday
                  </span>
                </div>
              )}
            </div>

            <div>
              <FieldLabel htmlFor="tt-image-file">
                Timetable image (PNG, JPEG, WEBP, max 20 MB; compressed if needed)
              </FieldLabel>

              <Input
                id="tt-image-file"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={extracting || preparingCrop}
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;

                  clearExtractionResults();
                  setSelectedFile(file);
                  resetCrop();

                  setPreviewUrl(
                    file ? URL.createObjectURL(file) : null
                  );
                }}
              />
            </div>

            {/* Only the confirmed isolated columns are sent to AI. */}

            {previewUrl && extractedSlots.length===0 && (
              <div className="space-y-2 rounded-xl border p-3">
                <p className="text-sm font-semibold">Select only TIME and {courseLabel || "your course"} columns</p>
                <p className="text-xs text-slate-500">Use a straight photo. Include the printed header and every time row. Tap top-left and bottom-right of TIME, then top-left and bottom-right of your course. Repeat for all six days. Do not include adjacent subjects.</p>
                <p className="text-sm font-medium">{cropPoints.length===24?"All columns selected":DAYS[Math.floor(cropPoints.length/4)].label+": "+["TIME top-left","TIME bottom-right","Course top-left","Course bottom-right"][cropPoints.length%4]}</p>
                <div className="max-h-[55vh] overflow-auto rounded border">
                  <div className="relative w-full">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={previewUrl} alt="Select timetable columns" className="block w-full cursor-crosshair" onClick={event=>{
                      if(extracting||preparingCrop||cropPoints.length>=24)return;
                      const r=event.currentTarget.getBoundingClientRect();
                      resetCrop([...cropPoints,{x:(event.clientX-r.left)/r.width,y:(event.clientY-r.top)/r.height}]);
                    }}/>
                    <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
                      {cropPoints.map((p,i)=>i%2===0?<circle key={i} cx={p.x*1000} cy={p.y*1000} r="4" fill="#10b981"/>:<rect key={i} x={Math.min(p.x,cropPoints[i-1].x)*1000} y={Math.min(p.y,cropPoints[i-1].y)*1000} width={Math.abs(p.x-cropPoints[i-1].x)*1000} height={Math.abs(p.y-cropPoints[i-1].y)*1000} fill={i%4===1?"#0ea5e9":"#10b981"} fillOpacity=".18" stroke={i%4===1?"#0ea5e9":"#10b981"} strokeWidth="2"/>)}
                    </svg>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" disabled={extracting||preparingCrop||!cropPoints.length} onClick={()=>resetCrop(cropPoints.slice(0,-1))}>Undo</Button>
                  <Button type="button" variant="outline" disabled={extracting||preparingCrop} onClick={()=>resetCrop()}>Reset</Button>
                  <Button type="button" disabled={extracting||preparingCrop||cropPoints.length!==24} onClick={()=>void prepareCrop()}>{preparingCrop?"Preparing...":"Preview isolated columns"}</Button>
                </div>
                {isolatedUrl && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">This is the only image AI will receive</p>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={isolatedUrl} alt="Isolated TIME and course columns" className="w-full rounded border"/>
                    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={cropConfirmed} disabled={extracting} onChange={event=>setCropConfirmed(event.target.checked)}/>I checked all six days, exact printed course headers, aligned time rows and no neighboring subjects.</label>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="lg"
                disabled={
                  !selectedFile ||
                  !isolatedFile || !cropConfirmed || preparingCrop ||
                  !courseLabel.trim() ||
                  extracting ||
                  !isOnline
                }
                onClick={() => void handleExtractImage()}
              >
                {extracting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Extracting...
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
                disabled={extracting || preparingCrop}
                onClick={() => {
                  closeImageImport();
                  openTimetableEditor();
                }}
              >
                Enter Manually
              </Button>
            </div>

            {/* One progress indicator instead of repeated boxes. */}

            {extracting && (
              <p
                role="status"
                className="text-xs text-slate-500 dark:text-slate-400"
              >
                Reading your course column and validating class timings...
              </p>
            )}

            {extractedSlots.length > 0 && (
              <div className="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  {invalidCount > 0 ? (
                    <AlertTriangle className="h-6 w-6 shrink-0 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  )}

                  <div>
                    <p className="text-base font-semibold">
                      {importedCourseLabel} Timetable
                    </p>
                    <p className="text-xs text-slate-500">
                      {filteredImportedSlots.length} valid classes
                      {" across "}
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

                {/* Keep original image available for verification. */}

                {previewUrl && (
                  <details className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">
                    <summary className="cursor-pointer text-xs font-medium text-slate-500">
                      View original image
                    </summary>

                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewUrl}
                      alt="Original timetable for comparison"
                      className="mt-3 w-full max-h-96 object-contain rounded-lg"
                    />
                  </details>
                )}

                <RejectedSlotsWarning
                  count={invalidCount}
                  slots={rejectedSlots}
                />

                {batchesDetected.length > 0 && (
                  <div>
                    <FieldLabel htmlFor="batch-filter">
                      Practical batch (optional)
                    </FieldLabel>

                    <SelectInput
                      id="batch-filter"
                      value={selectedBatch}
                      onChange={(event) =>
                        setSelectedBatch(event.target.value)
                      }
                    >
                      <option value="">
                        All batches of {importedCourseLabel}
                      </option>

                      {batchesDetected.map((batch) => (
                        <option key={batch} value={batch}>
                          {batch}
                        </option>
                      ))}
                    </SelectInput>

                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      Common classes without a batch label remain
                      included. Verify that they apply to your batch.
                    </p>
                  </div>
                )}

                <Alert variant="info">
                  Verify subjects, timings and lab sessions against
                  your original image. No classes have been saved yet.
                </Alert>

                {/* Only days containing extracted classes are shown. */}

                <div className="max-h-[42vh] overflow-y-auto space-y-3 pr-1">
                  {filteredImportedSlots.length === 0 && (
                    <p className="text-sm text-slate-500">
                      No classes match the selected batch.
                    </p>
                  )}

                  {DAYS.map((day) => {
                    const daySlots = filteredImportedSlots
                      .filter((slot) => slot.dayOfWeek === day.value)
                      .sort((a, b) =>
                        a.startTime.localeCompare(b.startTime)
                      );

                    if (daySlots.length === 0) return null;

                    return (
                      <div
                        key={day.value}
                        className="rounded-xl border border-slate-200 overflow-hidden dark:border-slate-800"
                      >
                        <div className="flex items-center justify-between bg-slate-100 px-3 py-2 dark:bg-slate-800/70">
                          <p className="text-sm font-semibold">
                            {day.label}
                          </p>

                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {daySlots.length} classes
                          </span>
                        </div>

                        <div className="p-2 space-y-2">
                          {daySlots.map((slot, index) => (
                            <div
                              key={index}
                              className="flex items-start gap-3 rounded-lg border border-slate-200 p-2.5 dark:border-slate-800"
                            >
                              <span
                                className="h-8 w-1 shrink-0 rounded-full"
                                style={{ backgroundColor: slot.color }}
                              />

                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold break-words">
                                  {slot.subjectName}
                                </p>

                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {formatTimeDisplay(
                                    slot.startTime,
                                    timeFmt
                                  )}
                                  {" – "}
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
                          ))}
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

                  Review &amp; Edit {importedCourseLabel} Schedule
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}