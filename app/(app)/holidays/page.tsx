"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarOff, Plus, RotateCcw, Sparkles } from "lucide-react";
import { useAppData } from "@/components/providers/AppDataProvider";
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
import { formatReadableDate } from "@/lib/dates/timezone";
import type { HolidaySuggestion } from "@/lib/holidays/suggestions";

const DAYS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

export default function HolidaysPage() {
  const { activeSemester } = useAppData();
  return <HolidaysContent key={activeSemester?.id ?? "none"} />;
}

function HolidaysContent() {
  const { activeSemester, holidays, isOnline, syncNow , accountFetch } = useAppData();

  const [weeklyOffs, setWeeklyOffs] = React.useState<number[]>(activeSemester?.weeklyOffDays ?? [0]);
  const [weeklyOffConflict, setWeeklyOffConflict] = React.useState<
    Array<{ id: string; subjectName: string; classDate: string }>
  >([]);
  const [confirmWeeklyConflict, setConfirmWeeklyConflict] =
    React.useState(false);

  const [title, setTitle] = React.useState("");
  const [startDate, setStartDate] = React.useState("");
  const [endDate, setEndDate] = React.useState("");
  const [holidayConflict, setHolidayConflict] = React.useState<
    Array<{
      id: string;
      subject_name_snapshot: string;
      class_date: string;
      attendance_status: string;
    }>
  >([]);
  const [confirmHolidayConflict, setConfirmHolidayConflict] =
    React.useState(false);

  const [country, setCountry] = React.useState("IN");
  const [region, setRegion] = React.useState("");
  const [suggestions, setSuggestions] = React.useState<HolidaySuggestion[]>([]);
  const [suggestionMsg, setSuggestionMsg] = React.useState<string | null>(null);

  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  if (!activeSemester) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Holidays &amp; Weekly Offs</h1>
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <p className="font-medium">No active semester</p>
            <Link href="/semesters">
              <Button size="sm">Start a Semester</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  async function saveWeeklyOffs() {
    if (!activeSemester) return;
    setError(null);
    setSuccess(null);
    if (!isOnline) {
      setError("Connect online to update semester weekly offs.");
      return;
    }
    setBusy(true);
    try {
      const res = await accountFetch(
        `/api/semesters/${activeSemester.id}/weekly-off`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            weeklyOffDays: weeklyOffs,
            confirmMarkedExclusion: confirmWeeklyConflict,
          }),
        }
      );
      const json = await res.json();
      if (res.status === 409 && json.code === "WEEKLY_OFF_MARKED_CONFLICT") {
        setWeeklyOffConflict(json.details?.affectedRecords ?? []);
        setError(json.error);
        return;
      }
      if (!res.ok) throw new Error(json.error ?? "Failed to update weekly offs");
      setWeeklyOffConflict([]);
      setConfirmWeeklyConflict(false);
      await syncNow();
      setSuccess("Weekly off days updated.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update weekly offs"
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAddHoliday(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSemester) return;
    setError(null);
    setSuccess(null);
    if (!isOnline) {
      setError("Connect online to save holidays.");
      return;
    }
    setBusy(true);
    try {
      const res = await accountFetch("/api/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          semesterId: activeSemester.id,
          title,
          startDate,
          endDate: endDate || startDate,
          source: "manual",
          confirmMarkedExclusion: confirmHolidayConflict,
        }),
      });
      const json = await res.json();
      if (
        res.status === 409 &&
        json.code === "HOLIDAY_MARKED_ATTENDANCE_CONFLICT"
      ) {
        setHolidayConflict(json.details?.affectedRecords ?? []);
        setError(json.error);
        return;
      }
      if (!res.ok) throw new Error(json.error ?? "Failed to add holiday");
      setHolidayConflict([]);
      setConfirmHolidayConflict(false);
      setTitle("");
      setStartDate("");
      setEndDate("");
      await syncNow();
      setSuccess(
        `Holiday added (${json.excludedCount ?? 0} regular class occurrence(s) excluded).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add holiday");
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreHoliday(id: string) {
    setError(null);
    setSuccess(null);
    if (!isOnline) {
      setError("Connect online to undo/restore holidays.");
      return;
    }
    setBusy(true);
    try {
      const res = await accountFetch(`/api/holidays/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to remove holiday");
      await syncNow();
      setSuccess(
        `Holiday removed and ${json.restoredCount ?? 0} class occurrence(s) restored.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove holiday");
    } finally {
      setBusy(false);
    }
  }

  async function loadHolidaySuggestions() {
    setError(null);
    setSuggestionMsg(null);
    try {
      const yr = new Date().getFullYear();
      const params = new URLSearchParams({
        mode: "suggestions",
        country,
        year: String(yr),
      });
      if (region.trim()) params.set("region", region.trim());
      const res = await accountFetch(`/api/holidays?${params.toString()}`);
      const json = await res.json();
      if (!json.configured) {
        setSuggestionMsg(json.message);
        setSuggestions([]);
      } else {
        setSuggestions(json.suggestions ?? []);
        if ((json.suggestions ?? []).length === 0) {
          setSuggestionMsg("No holidays returned for this region/year.");
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to fetch suggestions"
      );
    }
  }

  async function confirmSuggestion(s: HolidaySuggestion) {
    if (!activeSemester) return;
    setBusy(true);
    setError(null);
    try {
      const res = await accountFetch("/api/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          semesterId: activeSemester.id,
          title: s.title,
          startDate: s.date,
          endDate: s.date,
          source: "suggested_confirmed",
          confirmMarkedExclusion: false,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to confirm holiday");
      await syncNow();
      setSuccess(`Confirmed holiday "${s.title}" on ${s.date}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to confirm holiday");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Holidays &amp; Weekly Offs
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Regular classes on confirmed holidays and weekly offs are excluded
          from attendance counts and reminders.
        </p>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Weekly Offs */}
        <Card>
          <CardHeader>
            <CardTitle>Weekly Off Days</CardTitle>
            <CardDescription>
              Sunday is the default weekly off. Adjust for 5-day weeks or
              custom college schedules.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {DAYS.map((d) => {
                const active = weeklyOffs.includes(d.value);
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => {
                      setWeeklyOffs((prev) =>
                        active
                          ? prev.filter((x) => x !== d.value)
                          : [...prev, d.value]
                      );
                      setConfirmWeeklyConflict(false);
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      active
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                        : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>

            {weeklyOffConflict.length > 0 && (
              <Alert variant="warning" title="Affected Marked Attendance">
                <p className="text-xs mb-2">
                  {weeklyOffConflict.length} class(es) already have marked
                  attendance on those days. Their previous marks will be
                  preserved if you restore later.
                </p>
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmWeeklyConflict}
                    onChange={(e) => setConfirmWeeklyConflict(e.target.checked)}
                  />
                  <span>Confirm excluding affected marked classes</span>
                </label>
              </Alert>
            )}

            <Button disabled={busy} onClick={() => void saveWeeklyOffs()}>
              Save Weekly Offs
            </Button>
          </CardContent>
        </Card>

        {/* Add Holiday or Vacation Range */}
        <Card>
          <CardHeader>
            <CardTitle>Add Holiday / Vacation Range</CardTitle>
            <CardDescription>
              Mark a single day or a multi-day vacation as a holiday.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddHoliday} className="space-y-3.5">
              <div>
                <FieldLabel htmlFor="hol-title">Holiday name</FieldLabel>
                <Input
                  id="hol-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Winter Break or Republic Day"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <FieldLabel htmlFor="hol-start">Start date</FieldLabel>
                  <Input
                    id="hol-start"
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      if (!endDate || endDate < e.target.value) {
                        setEndDate(e.target.value);
                      }
                      setConfirmHolidayConflict(false);
                    }}
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="hol-end">End date</FieldLabel>
                  <Input
                    id="hol-end"
                    type="date"
                    required
                    min={startDate}
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setConfirmHolidayConflict(false);
                    }}
                  />
                </div>
              </div>

              {holidayConflict.length > 0 && (
                <Alert variant="warning" title="Already Marked Attendance">
                  <ul className="list-disc pl-4 text-xs mb-2">
                    {holidayConflict.map((c) => (
                      <li key={c.id}>
                        {c.subject_name_snapshot} on {c.class_date} (
                        {c.attendance_status})
                      </li>
                    ))}
                  </ul>
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmHolidayConflict}
                      onChange={(e) =>
                        setConfirmHolidayConflict(e.target.checked)
                      }
                    />
                    <span>
                      Exclude these classes and preserve marked state for restore
                    </span>
                  </label>
                </Alert>
              )}

              <Button type="submit" disabled={busy}>
                <Plus className="h-4 w-4" />
                Add Holiday
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Confirmed Holidays List with Undo/Restore */}
      <Card>
        <CardHeader>
          <CardTitle>Confirmed Holidays ({holidays.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {holidays.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500">
              <CalendarOff className="mx-auto h-7 w-7 text-slate-400 mb-1.5" />
              No holidays added for {activeSemester.name}.
            </div>
          ) : (
            <div className="space-y-2.5">
              {holidays.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                >
                  <div>
                    <p className="font-medium text-sm">{h.title}</p>
                    <p className="text-xs text-slate-500">
                      {h.startDate === h.endDate
                        ? formatReadableDate(h.startDate)
                        : `${formatReadableDate(h.startDate)} – ${formatReadableDate(h.endDate)}`}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleRestoreHoliday(h.id)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Undo / Restore Classes
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Festival Suggestions Adapter */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Festival &amp; Public Holiday Suggestions
          </CardTitle>
          <CardDescription>
            Suggestions never apply automatically because colleges vary in which
            festivals are observed. Review and confirm individually.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <FieldLabel htmlFor="hol-country">Country code</FieldLabel>
              <Input
                id="hol-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-28"
                placeholder="IN"
              />
            </div>
            <div>
              <FieldLabel htmlFor="hol-region">
                State / region (optional)
              </FieldLabel>
              <Input
                id="hol-region"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-44"
                placeholder="e.g. KA, MH"
              />
            </div>
            <Button variant="outline" onClick={() => void loadHolidaySuggestions()}>
              Fetch Suggestions
            </Button>
          </div>

          {suggestionMsg && <Alert variant="info">{suggestionMsg}</Alert>}

          {suggestions.length > 0 && (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {suggestions.map((s, idx) => (
                <div
                  key={`${s.date}-${idx}`}
                  className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-800"
                >
                  <div>
                    <p className="font-semibold">{s.title}</p>
                    <p className="text-slate-500">
                      {formatReadableDate(s.date)} · {s.type}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void confirmSuggestion(s)}
                  >
                    Confirm Holiday
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
