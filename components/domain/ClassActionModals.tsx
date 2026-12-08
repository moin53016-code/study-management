"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Alert, Button, FieldLabel, Input, SelectInput } from "@/components/ui/primitives";
import { useAppData } from "@/components/providers/AppDataProvider";
import { isDateExcludedByOffOrHoliday } from "@/features/timetable/schedule-engine";

export function AddExtraClassDialog({
  open,
  onOpenChange,
  defaultDate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultDate: string;
}) {
  const { selectedSemester, subjects, holidays, addExtraClassAction } =
    useAppData();
  const [subjectName, setSubjectName] = React.useState("");
  const [classDate, setClassDate] = React.useState(defaultDate);
  const [startTime, setStartTime] = React.useState("14:00");
  const [endTime, setEndTime] = React.useState("15:00");
  const [room, setRoom] = React.useState("");
  const [classType, setClassType] = React.useState<"theory" | "practical">(
    "theory"
  );
  const [color, setColor] = React.useState("#4f46e5");
  const [confirmHolidayOverride, setConfirmHolidayOverride] =
    React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const [previousDialog, setPreviousDialog] = React.useState({ open, defaultDate });

  // Reset date and confirmation when the dialog opens or its default changes.
  // Keep the other draft fields, as in the original dialog.
  if (previousDialog.open !== open || previousDialog.defaultDate !== defaultDate) {
    setPreviousDialog({ open, defaultDate });
    if (open) {
      setClassDate(defaultDate);
      setConfirmHolidayOverride(false);
      setError(null);
    }
  }

  if (!selectedSemester) return null;

  const exclusion = classDate
    ? isDateExcludedByOffOrHoliday(
        classDate,
        selectedSemester.weeklyOffDays,
        holidays
      )
    : { excluded: false, reason: null };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!selectedSemester) return;
    if (classDate < selectedSemester.startDate) {
      setError(
        `Extra class date cannot be earlier than semester start date (${selectedSemester.startDate}).`
      );
      return;
    }
    if (endTime <= startTime) {
      setError("End time must be after start time.");
      return;
    }
    if (exclusion.excluded && !confirmHolidayOverride) {
      setError(
        "Confirm below to override the holiday/weekly-off exclusion for this extra class."
      );
      return;
    }

    setBusy(true);
    try {
      await addExtraClassAction({
        subjectName,
        classDate,
        startTime,
        endTime,
        room: room.trim() || null,
        classType,
        color,
        confirmHolidayOverride: exclusion.excluded && confirmHolidayOverride,
      });
      setSubjectName("");
      setRoom("");
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add extra class");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Add Extra Class</DialogTitle>
        <DialogDescription>
          Adds a one-off Extra Class on {classDate} without altering your
          recurring weekly timetable.
        </DialogDescription>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {error && <Alert variant="error">{error}</Alert>}

          <div>
            <FieldLabel htmlFor="extra-subject">Subject / class name</FieldLabel>
            <Input
              id="extra-subject"
              list="existing-subjects-list"
              required
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="e.g. DBMS or Remedial Lab"
            />
            <datalist id="existing-subjects-list">
              {subjects.map((s) => (
                <option key={s.id} value={s.name} />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="extra-date">Date</FieldLabel>
              <Input
                id="extra-date"
                type="date"
                required
                min={selectedSemester.startDate}
                value={classDate}
                onChange={(e) => setClassDate(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="extra-type">Type</FieldLabel>
              <SelectInput
                id="extra-type"
                value={classType}
                onChange={(e) =>
                  setClassType(e.target.value as "theory" | "practical")
                }
              >
                <option value="theory">Theory</option>
                <option value="practical">Practical</option>
              </SelectInput>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <FieldLabel htmlFor="extra-start">Start time</FieldLabel>
              <Input
                id="extra-start"
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="extra-end">End time</FieldLabel>
              <Input
                id="extra-end"
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="extra-room">Room (opt.)</FieldLabel>
              <Input
                id="extra-room"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder="Lab 3"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <FieldLabel htmlFor="extra-color" className="mb-0">
              Tag color
            </FieldLabel>
            <input
              id="extra-color"
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-8 w-12 cursor-pointer rounded border border-slate-200 bg-transparent"
            />
          </div>

          {exclusion.excluded && (
            <Alert variant="warning" title="Holiday / Weekly Off Confirmation">
              <p className="mb-2">
                {classDate} is marked as a{" "}
                {exclusion.reason === "weekly_off"
                  ? "weekly off day"
                  : "confirmed holiday"}
                . Adding this extra class overrides the day-off exclusion for
                this extra class only; regular classes stay excluded.
              </p>
              <label className="flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmHolidayOverride}
                  onChange={(e) => setConfirmHolidayOverride(e.target.checked)}
                />
                <span>Confirm adding extra class on this day off</span>
              </label>
            </Alert>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Adding..." : "Add Extra Class"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
