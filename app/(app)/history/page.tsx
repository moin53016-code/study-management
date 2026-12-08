"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Check, Edit3, RotateCcw, X } from "lucide-react";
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
  LifecycleBadge,
  SelectInput,
} from "@/components/ui/primitives";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  canMarkAttendance,
  getOccurrenceLifecycle,
} from "@/features/attendance/calculations";
import { formatReadableDate, formatTimeDisplay } from "@/lib/dates/timezone";
import type { AttendanceStatus, DatedClassOccurrence } from "@/lib/types/domain";

const PAGE_SIZE = 25;

export default function HistoryPage() {
  return (
    <React.Suspense fallback={<p className="text-sm text-slate-500">Loading history...</p>}>
      <HistoryQuery />
    </React.Suspense>
  );
}

function HistoryQuery() {
  const searchParams = useSearchParams();
  const initialFilter = searchParams?.get("unmarked") === "1" ? "ended_unmarked" : "ALL";
  return <HistoryContent key={initialFilter} initialFilter={initialFilter} />;
}

function HistoryContent({ initialFilter }: { initialFilter: string }) {
  const {
    profile,
    semesters,
    selectedSemester,
    selectSemesterId,
    occurrences,
    attendanceRecords,
    markAttendanceAction,
  } = useAppData();

  const timeFmt = profile?.timeFormat ?? "12h";
  const [now] = React.useState(() => new Date());

  const [subjectFilter, setSubjectFilter] = React.useState("ALL");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [stateFilter, setStateFilter] = React.useState(initialFilter);
  const [page, setPage] = React.useState(1);

  const [editTarget, setEditTarget] =
    React.useState<DatedClassOccurrence | null>(null);
  const [editStatus, setEditStatus] = React.useState<AttendanceStatus>("present");
  const [editReason, setEditReason] = React.useState("");
  const [confirmArchived, setConfirmArchived] = React.useState(false);

  const attMap = React.useMemo(
    () => new Map(attendanceRecords.map((r) => [r.occurrenceId, r.status])),
    [attendanceRecords]
  );

  const uniqueSubjects = React.useMemo(() => {
    return Array.from(
      new Set(occurrences.map((o) => o.subjectNameSnapshot))
    ).sort();
  }, [occurrences]);

  const filtered = React.useMemo(() => {
    return occurrences
      .filter((o) => !o.deletedAt)
      .filter((o) => {
        if (subjectFilter !== "ALL" && o.subjectNameSnapshot !== subjectFilter) {
          return false;
        }
        if (dateFrom && o.classDate < dateFrom) return false;
        if (dateTo && o.classDate > dateTo) return false;

        const lifecycle = getOccurrenceLifecycle(
          o,
          attMap.get(o.id) ?? "unmarked",
          now
        );
        if (stateFilter === "extra") return o.isExtra;
        if (stateFilter !== "ALL" && lifecycle !== stateFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.classDate !== b.classDate) {
          return b.classDate.localeCompare(a.classDate);
        }
        return b.startTime.localeCompare(a.startTime);
      });
  }, [occurrences, subjectFilter, dateFrom, dateTo, stateFilter, attMap, now]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const isArchived = selectedSemester?.status === "archived";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">History</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Historical class snapshots preserve original subject names and timings.
        </p>
      </div>

      {isArchived && (
        <Alert variant="info">
          Viewing archived semester <strong>{selectedSemester?.name}</strong>{" "}
          (read-only default). Explicit edits require confirmation and are
          recorded in the audit trail.
        </Alert>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="pt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <FieldLabel htmlFor="hist-sem">Semester</FieldLabel>
            <SelectInput
              id="hist-sem"
              value={selectedSemester?.id ?? ""}
              onChange={(e) => {
                selectSemesterId(e.target.value || null);
                setPage(1);
              }}
            >
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.status})
                </option>
              ))}
            </SelectInput>
          </div>

          <div>
            <FieldLabel htmlFor="hist-subj">Subject / class</FieldLabel>
            <SelectInput
              id="hist-subj"
              value={subjectFilter}
              onChange={(e) => {
                setSubjectFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">All classes</option>
              {uniqueSubjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </SelectInput>
          </div>

          <div>
            <FieldLabel htmlFor="hist-state">Status / Filter</FieldLabel>
            <SelectInput
              id="hist-state"
              value={stateFilter}
              onChange={(e) => {
                setStateFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">All records</option>
              <option value="ended_unmarked">Unmarked (Ended)</option>
              <option value="present">Present</option>
              <option value="absent">Absent</option>
              <option value="cancelled">Cancelled</option>
              <option value="holiday_excluded">Holiday Excluded</option>
              <option value="extra">Extra Classes</option>
            </SelectInput>
          </div>

          <div>
            <FieldLabel htmlFor="hist-from">From date</FieldLabel>
            <Input
              id="hist-from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div>
            <FieldLabel htmlFor="hist-to">To date</FieldLabel>
            <Input
              id="hist-to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </CardContent>
      </Card>

      {/* Main Clean History Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-medium text-slate-500">
            Showing {paginated.length} of {filtered.length} record
            {filtered.length === 1 ? "" : "s"}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {paginated.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              No records match the selected filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                  <tr>
                    <th className="px-4 py-3 font-medium">Subject / Class</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">Actual Timing</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginated.map((occ) => {
                    const currentAtt = attMap.get(occ.id) ?? "unmarked";
                    const lifecycle = getOccurrenceLifecycle(
                      occ,
                      currentAtt,
                      now
                    );
                    const eligible = canMarkAttendance(occ, now);

                    return (
                      <tr
                        key={occ.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-4 py-3 font-medium">
                          <div className="flex items-center gap-2">
                            <span>{occ.subjectNameSnapshot}</span>
                            {occ.isExtra && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                Extra
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatReadableDate(occ.classDate)}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatTimeDisplay(occ.startTime, timeFmt)}–
                          {formatTimeDisplay(occ.endTime, timeFmt)}
                        </td>
                        <td className="px-4 py-3">
                          <LifecycleBadge lifecycle={lifecycle} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          {eligible.allowed ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit attendance for ${occ.subjectNameSnapshot} on ${occ.classDate}`}
                              onClick={() => {
                                setEditTarget(occ);
                                setEditStatus(currentAtt);
                                setEditReason("");
                                setConfirmArchived(false);
                              }}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Explicit Attendance Edit / Archived Correction Dialog */}
      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(o) => !o && setEditTarget(null)}
      >
        <DialogContent>
          <DialogTitle>
            {isArchived ? "Correct Archived Attendance" : "Edit Attendance"}
          </DialogTitle>
          <DialogDescription>
            {editTarget?.subjectNameSnapshot} ·{" "}
            {editTarget ? formatReadableDate(editTarget.classDate) : ""} (
            {editTarget
              ? `${formatTimeDisplay(editTarget.startTime, timeFmt)}–${formatTimeDisplay(editTarget.endTime, timeFmt)}`
              : ""}
            )
          </DialogDescription>

          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button
                variant={editStatus === "present" ? "success" : "outline"}
                size="sm"
                onClick={() => setEditStatus("present")}
              >
                <Check className="h-3.5 w-3.5" />
                Present
              </Button>
              <Button
                variant={editStatus === "absent" ? "danger" : "outline"}
                size="sm"
                onClick={() => setEditStatus("absent")}
              >
                <X className="h-3.5 w-3.5" />
                Absent
              </Button>
              <Button
                variant={editStatus === "unmarked" ? "secondary" : "outline"}
                size="sm"
                onClick={() => setEditStatus("unmarked")}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Unmarked
              </Button>
            </div>

            <div>
              <FieldLabel htmlFor="edit-reason">
                Correction note {isArchived ? "(recommended for audit log)" : "(optional)"}
              </FieldLabel>
              <Input
                id="edit-reason"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="e.g. Medical leave approved"
              />
            </div>

            {isArchived && (
              <Alert variant="warning">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmArchived}
                    onChange={(e) => setConfirmArchived(e.target.checked)}
                  />
                  <span>
                    Confirm modifying an archived semester record (logged in
                    audit trail)
                  </span>
                </label>
              </Alert>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditTarget(null)}>
                Cancel
              </Button>
              <Button
                disabled={isArchived && !confirmArchived}
                onClick={async () => {
                  if (!editTarget) return;
                  const prev = attMap.get(editTarget.id) ?? "unmarked";
                  await markAttendanceAction({
                    occurrenceId: editTarget.id,
                    status: editStatus,
                    previousStatus: prev,
                    reason: editReason.trim() || undefined,
                    allowArchivedCorrection: isArchived,
                  });
                  setEditTarget(null);
                }}
              >
                Save Change
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
