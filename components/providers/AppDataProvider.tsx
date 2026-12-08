"use client";

import * as React from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useRouter } from "next/navigation";
import {
  clearUserOfflineDb,
  getPendingMutationCount,
  getStoredConflicts,
  getUserOfflineDb,
  setStoredConflicts,
} from "@/lib/offline/db";
import {
  queueAttendanceMarkOffline,
  queueBulkAttendanceOffline,
  queueExtraClassOffline,
  queueOccurrenceStatusOffline,
  runSyncCycle,
  type SyncState,
} from "@/features/sync/sync-engine";
import {
  createSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/auth/supabase-browser";
import type {
  AttendanceRecord,
  AttendanceStatus,
  DatedClassOccurrence,
  Holiday,
  NotificationItem,
  Profile,
  Semester,
  SubjectIdentity,
  SyncConflict,
  TimetableVersion,
  WeeklyClassSlot,
} from "@/lib/types/domain";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Alert, Button } from "@/components/ui/primitives";
import { useTheme } from "@/components/providers/ThemeProvider";

export interface UndoToast {
  message: string;
  undo: () => Promise<void>;
}

interface AppDataContextValue {
  userId: string | null;
  authEmail: string | null;
  loading: boolean;
  isOnline: boolean;
  syncState: SyncState;
  syncError: string | null;
  pendingCount: number;
  conflicts: SyncConflict[];
  profile: Profile | null;
  semesters: Semester[];
  activeSemester: Semester | null;
  selectedSemester: Semester | null;
  selectSemesterId: (id: string | null) => void;
  subjects: SubjectIdentity[];
  timetableVersions: TimetableVersion[];
  weeklySlots: WeeklyClassSlot[];
  holidays: Holiday[];
  occurrences: DatedClassOccurrence[];
  attendanceRecords: AttendanceRecord[];
  notifications: NotificationItem[];
  unreadNotificationCount: number;
  undoToast: UndoToast | null;
  dismissUndo: () => void;
  syncNow: () => Promise<void>;
  markAttendanceAction: (params: {
    occurrenceId: string;
    status: AttendanceStatus;
    previousStatus?: AttendanceStatus;
    reason?: string;
    allowArchivedCorrection?: boolean;
  }) => Promise<void>;
  bulkMarkAttendanceAction: (params: {
    classDate: string;
    status: "present" | "absent";
    overwriteExisting: boolean;
  }) => Promise<void>;
  cancelOrRestoreAction: (params: {
    occurrenceId: string;
    action: "cancel" | "restore";
    reason?: string;
  }) => Promise<void>;
  addExtraClassAction: (params: {
    subjectName: string;
    classDate: string;
    startTime: string;
    endTime: string;
    room?: string | null;
    classType: "theory" | "practical";
    color: string;
    confirmHolidayOverride: boolean;
  }) => Promise<void>;
  resolveConflictAction: (
    conflict: SyncConflict,
    choice: "keep_mine" | "use_server"
  ) => Promise<void>;
  refreshNotifications: () => Promise<void>;
  signOutSafely: () => Promise<void>;
}

const AppDataContext = React.createContext<AppDataContextValue | null>(null);

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const [userId, setUserId] = React.useState<string | null>(null);
  const [authEmail, setAuthEmail] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [isOnline, setIsOnline] = React.useState(true);
  const [syncState, setSyncState] = React.useState<SyncState>("synced");
  const [syncError, setSyncError] = React.useState<string | null>(null);
  const [selectedSemesterId, setSelectedSemesterId] = React.useState<string | null>(null);
  const [notifications, setNotifications] = React.useState<NotificationItem[]>([]);
  const [conflicts, setConflicts] = React.useState<SyncConflict[]>([]);
  const [undoToast, setUndoToast] = React.useState<UndoToast | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = React.useState(false);
  const [logoutPendingCount, setLogoutPendingCount] = React.useState(0);
  const syncInFlightRef = React.useRef(false);

  // Register Service Worker
  React.useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => {
      setIsOnline(false);
      setSyncState("offline");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Resolve authenticated Supabase user
  React.useEffect(() => {
    if (!isSupabaseConfigured()) {
      setLoading(false);
      return;
    }
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(({ data }) => {
      setUserId(data.user?.id ?? null);
      setAuthEmail(data.user?.email ?? null);
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id ?? null);
      setAuthEmail(session?.user?.email ?? null);
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  // Reactive Dexie queries scoped strictly to userId
  const offlineData = useLiveQuery(async () => {
    if (!userId) return null;
    const db = getUserOfflineDb(userId);
    const [
      profiles,
      semesters,
      subjects,
      timetableVersions,
      weeklySlots,
      holidays,
      occurrences,
      attendanceRecords,
      pendingCount,
      storedConflicts,
    ] = await Promise.all([
      db.profiles.toArray(),
      db.semesters.toArray(),
      db.subjects.toArray(),
      db.timetableVersions.toArray(),
      db.weeklySlots.toArray(),
      db.holidays.toArray(),
      db.occurrences.toArray(),
      db.attendanceRecords.toArray(),
      db.syncQueue.count(),
      getStoredConflicts(userId),
    ]);
    return {
      profile: profiles[0] ?? null,
      semesters,
      subjects,
      timetableVersions,
      weeklySlots,
      holidays,
      occurrences,
      attendanceRecords,
      pendingCount,
      storedConflicts,
    };
  }, [userId]);

  const profile = offlineData?.profile ?? null;
  const semesters = offlineData?.semesters ?? [];
  const activeSemester =
    semesters.find((s) => s.status === "active") ?? null;
  const selectedSemester =
    (selectedSemesterId
      ? semesters.find((s) => s.id === selectedSemesterId)
      : undefined) ?? activeSemester;

  const targetSemId = selectedSemester?.id ?? null;

  const subjects = React.useMemo(
    () =>
      (offlineData?.subjects ?? []).filter(
        (s) => !targetSemId || s.semesterId === targetSemId
      ),
    [offlineData?.subjects, targetSemId]
  );

  const timetableVersions = React.useMemo(
    () =>
      (offlineData?.timetableVersions ?? []).filter(
        (v) => !targetSemId || v.semesterId === targetSemId
      ),
    [offlineData?.timetableVersions, targetSemId]
  );

  const weeklySlots = React.useMemo(
    () =>
      (offlineData?.weeklySlots ?? []).filter(
        (s) => !targetSemId || s.semesterId === targetSemId
      ),
    [offlineData?.weeklySlots, targetSemId]
  );

  const holidays = React.useMemo(
    () =>
      (offlineData?.holidays ?? []).filter(
        (h) => (!targetSemId || h.semesterId === targetSemId) && !h.deletedAt
      ),
    [offlineData?.holidays, targetSemId]
  );

  const occurrences = React.useMemo(
    () =>
      (offlineData?.occurrences ?? []).filter(
        (o) => (!targetSemId || o.semesterId === targetSemId) && !o.deletedAt
      ),
    [offlineData?.occurrences, targetSemId]
  );

  const attendanceRecords = React.useMemo(
    () =>
      (offlineData?.attendanceRecords ?? []).filter(
        (a) => !targetSemId || a.semesterId === targetSemId
      ),
    [offlineData?.attendanceRecords, targetSemId]
  );

  const pendingCount = offlineData?.pendingCount ?? 0;

  React.useEffect(() => {
    if (offlineData?.storedConflicts) {
      setConflicts(offlineData.storedConflicts);
    }
  }, [offlineData?.storedConflicts]);

  React.useEffect(() => {
    if (profile?.theme) {
      setTheme(profile.theme);
    }
  }, [profile?.theme, setTheme]);

  const refreshNotifications = React.useCallback(async () => {
    if (!userId || !isOnline) return;
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications ?? []);
      }
    } catch {
      // Offline — keep existing notifications
    }
  }, [userId, isOnline]);

  const syncNow = React.useCallback(async () => {
    if (!userId) return;
    if (!navigator.onLine) {
      setSyncState("offline");
      return;
    }
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setSyncState("syncing");
    setSyncError(null);
    try {
      const res = await runSyncCycle(userId, selectedSemesterId ?? undefined);
      setConflicts(res.conflicts);
      if (res.ok) {
        setSyncState("synced");
        await refreshNotifications();
      } else {
        setSyncError(res.error ?? "Sync failed");
        setSyncState(navigator.onLine ? "sync_failed" : "offline");
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Sync failed");
      setSyncState(navigator.onLine ? "sync_failed" : "offline");
    } finally {
      syncInFlightRef.current = false;
    }
  }, [userId, selectedSemesterId, refreshNotifications]);

  // Trigger sync on startup, semester switch, online recovery, and app visibility return
  React.useEffect(() => {
    if (!userId) return;
    syncNow();
  }, [userId, selectedSemesterId, syncNow]);

  React.useEffect(() => {
    if (!userId) return;
    const onOnline = () => syncNow();
    const onVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        syncNow();
      }
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, syncNow]);

  // Retry failed/pending mutations gently every 30s when online
  React.useEffect(() => {
    if (!userId || pendingCount === 0 || !isOnline) return;
    setSyncState("sync_pending");
    const timer = setTimeout(() => {
      syncNow();
    }, 15000);
    return () => clearTimeout(timer);
  }, [userId, pendingCount, isOnline, syncNow]);

  const markAttendanceAction = React.useCallback(
    async (params: {
      occurrenceId: string;
      status: AttendanceStatus;
      previousStatus?: AttendanceStatus;
      reason?: string;
      allowArchivedCorrection?: boolean;
    }) => {
      if (!userId || !selectedSemester) return;
      await queueAttendanceMarkOffline({
        userId,
        semesterId: selectedSemester.id,
        occurrenceId: params.occurrenceId,
        status: params.status,
        reason: params.reason,
        allowArchivedCorrection: params.allowArchivedCorrection,
      });
      setSyncState(navigator.onLine ? "sync_pending" : "saved_local");

      const prev = params.previousStatus ?? "unmarked";
      setUndoToast({
        message:
          params.status === "unmarked"
            ? "Returned class to unmarked"
            : `Marked ${params.status === "present" ? "Present" : "Absent"}`,
        undo: async () => {
          await queueAttendanceMarkOffline({
            userId,
            semesterId: selectedSemester.id,
            occurrenceId: params.occurrenceId,
            status: prev,
            allowArchivedCorrection: params.allowArchivedCorrection,
          });
          setUndoToast(null);
          if (navigator.onLine) void syncNow();
        },
      });

      if (navigator.onLine) {
        void syncNow();
      }
    },
    [userId, selectedSemester, syncNow]
  );

  const bulkMarkAttendanceAction = React.useCallback(
    async (params: {
      classDate: string;
      status: "present" | "absent";
      overwriteExisting: boolean;
    }) => {
      if (!userId || !selectedSemester) return;
      await queueBulkAttendanceOffline({
        userId,
        semesterId: selectedSemester.id,
        classDate: params.classDate,
        status: params.status,
        overwriteExisting: params.overwriteExisting,
      });
      setSyncState(navigator.onLine ? "sync_pending" : "saved_local");
      if (navigator.onLine) {
        void syncNow();
      }
    },
    [userId, selectedSemester, syncNow]
  );

  const cancelOrRestoreAction = React.useCallback(
    async (params: {
      occurrenceId: string;
      action: "cancel" | "restore";
      reason?: string;
    }) => {
      if (!userId) return;
      await queueOccurrenceStatusOffline({
        userId,
        occurrenceId: params.occurrenceId,
        action: params.action,
        reason: params.reason,
      });
      setSyncState(navigator.onLine ? "sync_pending" : "saved_local");
      if (params.action === "cancel") {
        setUndoToast({
          message: "Class cancelled",
          undo: async () => {
            await queueOccurrenceStatusOffline({
              userId,
              occurrenceId: params.occurrenceId,
              action: "restore",
            });
            setUndoToast(null);
            if (navigator.onLine) void syncNow();
          },
        });
      }
      if (navigator.onLine) {
        void syncNow();
      }
    },
    [userId, syncNow]
  );

  const addExtraClassAction = React.useCallback(
    async (params: {
      subjectName: string;
      classDate: string;
      startTime: string;
      endTime: string;
      room?: string | null;
      classType: "theory" | "practical";
      color: string;
      confirmHolidayOverride: boolean;
    }) => {
      if (!userId || !selectedSemester) return;
      await queueExtraClassOffline({
        userId,
        semester: selectedSemester,
        ...params,
      });
      setSyncState(navigator.onLine ? "sync_pending" : "saved_local");
      if (navigator.onLine) {
        void syncNow();
      }
    },
    [userId, selectedSemester, syncNow]
  );

  const resolveConflictAction = React.useCallback(
    async (conflict: SyncConflict, choice: "keep_mine" | "use_server") => {
      if (!userId) return;
      if (choice === "keep_mine") {
        // Force overwrite on server without baseVersion check
        const res = await fetch("/api/attendance/mark", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            occurrenceId: conflict.occurrenceId,
            status: conflict.clientStatus,
            reason: "Resolved multi-device sync conflict (kept local device choice)",
          }),
        });
        if (!res.ok) {
          throw new Error("Failed to resolve conflict on server");
        }
      }
      const remaining = conflicts.filter(
        (c) => c.occurrenceId !== conflict.occurrenceId
      );
      await setStoredConflicts(userId, remaining);
      setConflicts(remaining);
      await syncNow();
    },
    [userId, conflicts, syncNow]
  );

  const performLogout = React.useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    const uid = userId;
    await supabase.auth.signOut();
    if (uid) {
      await clearUserOfflineDb(uid);
    }
    setUserId(null);
    setAuthEmail(null);
    setLogoutConfirmOpen(false);
    router.replace("/login");
  }, [userId, router]);

  const signOutSafely = React.useCallback(async () => {
    if (userId) {
      const count = await getPendingMutationCount(userId);
      if (count > 0) {
        setLogoutPendingCount(count);
        setLogoutConfirmOpen(true);
        return;
      }
    }
    await performLogout();
  }, [userId, performLogout]);

  const unreadNotificationCount = notifications.filter((n) => !n.isRead).length;

  return (
    <AppDataContext.Provider
      value={{
        userId,
        authEmail,
        loading,
        isOnline,
        syncState: !isOnline ? "offline" : pendingCount > 0 && syncState === "synced" ? "sync_pending" : syncState,
        syncError,
        pendingCount,
        conflicts,
        profile,
        semesters,
        activeSemester,
        selectedSemester,
        selectSemesterId: setSelectedSemesterId,
        subjects,
        timetableVersions,
        weeklySlots,
        holidays,
        occurrences,
        attendanceRecords,
        notifications,
        unreadNotificationCount,
        undoToast,
        dismissUndo: () => setUndoToast(null),
        syncNow,
        markAttendanceAction,
        bulkMarkAttendanceAction,
        cancelOrRestoreAction,
        addExtraClassAction,
        resolveConflictAction,
        refreshNotifications,
        signOutSafely,
      }}
    >
      {children}

      {/* Undo Toast */}
      {undoToast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lg dark:border-slate-700"
        >
          <span>{undoToast.message}</span>
          <button
            type="button"
            onClick={() => void undoToast.undo()}
            className="font-semibold text-indigo-300 hover:text-indigo-200 focus-visible:outline-none focus-visible:underline"
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setUndoToast(null)}
            className="text-slate-400 hover:text-white ml-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* Logout Warning Dialog when unsynced offline changes exist */}
      <Dialog open={logoutConfirmOpen} onOpenChange={setLogoutConfirmOpen}>
        <DialogContent>
          <DialogTitle>Unsynced Offline Changes</DialogTitle>
          <DialogDescription>
            You have {logoutPendingCount} unsynced change
            {logoutPendingCount === 1 ? "" : "s"} saved on this device. Signing
            out clears local device data to protect your privacy on shared
            devices.
          </DialogDescription>
          <Alert variant="warning" className="mt-3">
            Sync before signing out so you do not lose offline attendance updates.
          </Alert>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setLogoutConfirmOpen(false)}
            >
              Stay Signed In
            </Button>
            {isOnline && (
              <Button
                variant="primary"
                onClick={async () => {
                  await syncNow();
                  const left = userId ? await getPendingMutationCount(userId) : 0;
                  if (left === 0) {
                    await performLogout();
                  } else {
                    setLogoutPendingCount(left);
                  }
                }}
              >
                Sync &amp; Sign Out
              </Button>
            )}
            <Button variant="danger" onClick={() => void performLogout()}>
              Discard &amp; Sign Out
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Multi-Device Sync Conflict Resolution Modal */}
      <Dialog open={conflicts.length > 0}>
        <DialogContent>
          <DialogTitle>Sync Conflict Detected</DialogTitle>
          <DialogDescription>
            Another device updated attendance for the same class while this
            device was offline. Choose which status to keep.
          </DialogDescription>
          {conflicts[0] && (
            <div className="mt-4 space-y-3">
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                <p className="font-medium text-sm">
                  {conflicts[0].subjectName}
                </p>
                <p className="text-xs text-slate-500">
                  {conflicts[0].classDate} at {conflicts[0].startTime}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-md bg-indigo-50 p-2.5 dark:bg-indigo-950/50">
                    <p className="text-slate-500 dark:text-slate-400">
                      This Device
                    </p>
                    <p className="font-semibold capitalize mt-0.5">
                      {conflicts[0].clientStatus}
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-100 p-2.5 dark:bg-slate-800">
                    <p className="text-slate-500 dark:text-slate-400">
                      Other Device (Server)
                    </p>
                    <p className="font-semibold capitalize mt-0.5">
                      {conflicts[0].serverStatus}
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    void resolveConflictAction(conflicts[0], "use_server")
                  }
                >
                  Use Server ({conflicts[0].serverStatus})
                </Button>
                <Button
                  variant="primary"
                  onClick={() =>
                    void resolveConflictAction(conflicts[0], "keep_mine")
                  }
                >
                  Keep This Device ({conflicts[0].clientStatus})
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AppDataContext.Provider>
  );
}

export function useAppData() {
  const ctx = React.useContext(AppDataContext);
  if (!ctx) {
    throw new Error("useAppData must be used inside AppDataProvider");
  }
  return ctx;
}
