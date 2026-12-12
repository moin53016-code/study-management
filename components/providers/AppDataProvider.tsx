"use client";

import * as React from "react";
import {officialRetryDelay} from "@/lib/official-timetable/retry-policy";
import { useLiveQuery } from "dexie-react-hooks";
import { usePathname, useRouter } from "next/navigation";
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
  semesterSnapshotKey,
  type SyncState,
} from "@/features/sync/sync-engine";
import { authClient, AUTH_PREVIEW_ONLY } from "@/lib/auth/client";
import { accountHeaders, accountMatches, ACCOUNT_HEADER } from "@/lib/auth/account-binding";
import { readApplicationSession, notifyAuthSessionChanged, SESSION_EVENT, SESSION_STORAGE_KEY, subscribeOnline, onlineSnapshot, serverOnlineSnapshot, AccountDeactivatedError, DEACTIVATED_MESSAGE, type BrowserIdentity } from "@/lib/auth/browser-session";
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
  authError: string | null;
  accountFetch: (url: string, init?: RequestInit) => Promise<Response>;
  isOnline: boolean;
  syncState: SyncState;
  syncError: string | null;
  officialSyncStatus: string;
  officialUpdateSequence: number;
  retryOfficialSync: () => void;
  pendingCount: number;
  conflicts: SyncConflict[];
  profile: Profile | null;
  semesters: Semester[];
  activeSemester: Semester | null;
  selectedSemester: Semester | null;
  semesterDataReady: boolean;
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
  syncNow: (options?: { fresh?: boolean }) => Promise<void>;
  saveAttendanceTarget: (target: number) => Promise<{ synced: boolean }>;
  saveDailyAttendanceEdits: (classDate: string, changes: Record<string, { status: AttendanceStatus | "cancelled"; reason?: string }>) => Promise<void>;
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

interface SessionState {
  identity: BrowserIdentity | null;
  loading: boolean;
  error: string | null;
}
const EMPTY_CONFLICTS: SyncConflict[] = [];

/** Account-scoped subtree is remounted on identity changes, not reused for another account. */
export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [state, setState] = React.useState<SessionState>({ identity: null, loading: true, error: null });

  React.useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  React.useEffect(() => {
    if (AUTH_PREVIEW_ONLY) return;
    let disposed = false;
    let request: AbortController | null = null;
    let lastSuccessfulCheck = 0;

    function refresh(force = false) {
      if (navigator.onLine && !force && (request || Date.now() - lastSuccessfulCheck < 5000)) return;
      request?.abort();
      request = null;
      if (!navigator.onLine) {
        // In-memory authorization only. Never infer identity from IndexedDB/localStorage.
        setState(previous => previous.identity
          ? { ...previous, loading: false }
          : { identity: null, loading: false, error: "Connect to the internet and sign in to open your study data." });
        return;
      }
      const controller = new AbortController();
      request = controller;
      void readApplicationSession(controller.signal).then(identity => {
        if (!disposed && !controller.signal.aborted) {
          lastSuccessfulCheck = Date.now();
          setState(previous => previous.identity?.id === identity?.id && previous.identity?.email === identity?.email
            && previous.identity?.name === identity?.name && !previous.loading && !previous.error
            ? previous : { identity, loading: false, error: null });
        }
      }).catch((error: unknown) => {
        if (!disposed && !controller.signal.aborted) {
          setState({ identity: null, loading: false, error: error instanceof AccountDeactivatedError ? DEACTIVATED_MESSAGE : "Unable to verify your session. Reconnect or reload to try again." });
        }
      }).finally(() => {
        if (request === controller) request = null;
      });
    }
    function invalidate() {
      request?.abort();
      // Explicit sign-out/account-change event locks the previous account immediately.
      setState({ identity: null, loading: true, error: null });
      refresh(true);
    }
    function onStorage(event: StorageEvent) {
      if (event.key === SESSION_STORAGE_KEY || event.key === null) invalidate();
    }
    function onVisibility() {
      if (document.visibilityState === "visible") refresh();
    }
    // Schedule initial browser work after mounting; no synchronous effect state initialization.
    const start = window.setTimeout(() => refresh(true), 0);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) refresh();
    }, 30000);
    const onFocus = () => refresh();
    const onNetworkChange = () => refresh(true);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onNetworkChange);
    window.addEventListener("offline", onNetworkChange);
    window.addEventListener(SESSION_EVENT, invalidate);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      request?.abort();
      window.clearTimeout(start);
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onNetworkChange);
      window.removeEventListener("offline", onNetworkChange);
      window.removeEventListener(SESSION_EVENT, invalidate);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [pathname]);

  const identity = AUTH_PREVIEW_ONLY ? null : state.identity;
  return <ScopedAppDataProvider key={identity ? `account:${identity.id}` : "signed-out"}
    identity={identity} loading={!AUTH_PREVIEW_ONLY && state.loading}
    authError={AUTH_PREVIEW_ONLY ? null : state.error}>{children}</ScopedAppDataProvider>;
}

function ScopedAppDataProvider({ children, identity, loading, authError }: {
  children: React.ReactNode;
  identity: BrowserIdentity | null;
  loading: boolean;
  authError: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { setTheme } = useTheme();
  const userId = identity?.id ?? null;
  const authEmail = identity?.email ?? null;
  const isOnline = React.useSyncExternalStore(subscribeOnline, onlineSnapshot, serverOnlineSnapshot);
  const [syncState, setSyncState] = React.useState<SyncState>("synced");
  const [syncError, setSyncError] = React.useState<string | null>(null);
  const [selectedSemesterId, setSelectedSemesterId] = React.useState<string | null>(null);
  const [notifications, setNotifications] = React.useState<NotificationItem[]>([]);
  const [undoToast, setUndoToast] = React.useState<UndoToast | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = React.useState(false);
  const [logoutPendingCount, setLogoutPendingCount] = React.useState(0);
  const syncInFlightRef = React.useRef<Promise<void> | null>(null);
  const requestControllerRef = React.useRef<AbortController | null>(null);
  const closingRef = React.useRef(false);
  const mountedRef = React.useRef(false);
  const [logoutBusy, setLogoutBusy] = React.useState(false);
  const [logoutError, setLogoutError] = React.useState<string | null>(null);

  React.useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();
    requestControllerRef.current = controller;
    return () => {
      mountedRef.current = false;
      controller.abort();
      requestControllerRef.current = null;
    };
  }, []);

  /** Every app request is bound to this subtree's verified identity. */
  const accountFetch = React.useCallback(async (url: string, init?: RequestInit): Promise<Response> => {
    if (!userId || closingRef.current || !mountedRef.current) throw new Error("Sign in again before making changes.");
    if (!url.startsWith("/api/") || url.startsWith("/api/auth/")) throw new Error("Invalid application API path.");
    const signal = requestControllerRef.current?.signal;
    if (signal?.aborted) throw new Error("Your account changed. Try again.");
    const response = await fetch(url, {
      ...init, credentials: "same-origin", cache: "no-store",
      headers: accountHeaders(userId, init?.headers),
      signal: init?.signal && signal ? AbortSignal.any([init.signal, signal]) : init?.signal ?? signal,
    });
    if (response.status === 401 || response.status === 403 || response.status === 409) {
      const body = await response.clone().json().catch(() => null);
      if (response.status === 401 || body?.code === "ACCOUNT_MISMATCH" || body?.code === "EMAIL_NOT_VERIFIED" || body?.code === "ACCOUNT_DEACTIVATED") {
        if (body?.code === "ACCOUNT_DEACTIVATED") {
          closingRef.current = true;
          requestControllerRef.current?.abort();
          notifyAuthSessionChanged();
        } else {
          window.dispatchEvent(new Event(SESSION_EVENT));
        }
      }
    }
    if (signal?.aborted) throw new Error("Your account changed. Try again.");
    return response;
  }, [userId]);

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
      meta,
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
      db.meta.toArray(),
    ]);
    return {
      profile: profiles.find(item => item.authUserId === userId) ?? null,
      semesters,
      subjects,
      timetableVersions,
      weeklySlots,
      holidays,
      occurrences,
      attendanceRecords,
      pendingCount,
      storedConflicts,
      meta,
    };
  }, [userId]);

  const profile = offlineData?.profile ?? null;
  const semesters = React.useMemo(() => offlineData?.semesters ?? [], [offlineData?.semesters]);
  const activeSemester =
    semesters.find((s) => s.status === "active") ?? null;
  // Only History is allowed to select archived records. All operational pages
  // always use the active semester, regardless of the previous History selection.
  const isHistory = pathname === "/history" || pathname?.startsWith("/history/");
  const selectedSemester = (isHistory && selectedSemesterId
    ? semesters.find(s => s.id === selectedSemesterId)
    : undefined) ?? activeSemester;
  const targetSemId = selectedSemester?.id ?? null;
  // Existing pre-upgrade caches with actual records can still be read offline.
  // Empty/not-yet-downloaded bundles must not be displayed as zero attendance.
  const semesterDataReady = !targetSemId || !!offlineData?.meta.some(m => m.key === semesterSnapshotKey(targetSemId)) ||
    !!offlineData?.occurrences.some(o => o.semesterId === targetSemId) ||
    !!offlineData?.weeklySlots.some(s => s.semesterId === targetSemId) ||
    !!offlineData?.timetableVersions.some(v => v.semesterId === targetSemId);

  const subjects = React.useMemo(
    () =>
      (offlineData?.subjects ?? []).filter(
        (s) => s.semesterId === targetSemId
      ),
    [offlineData?.subjects, targetSemId]
  );

  const timetableVersions = React.useMemo(
    () =>
      (offlineData?.timetableVersions ?? [])
        .filter((v) => v.semesterId === targetSemId)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.versionNumber - a.versionNumber),
    [offlineData?.timetableVersions, targetSemId]
  );

  const weeklySlots = React.useMemo(
    () =>
      (offlineData?.weeklySlots ?? []).filter(
        (s) => s.semesterId === targetSemId
      ),
    [offlineData?.weeklySlots, targetSemId]
  );

  const holidays = React.useMemo(
    () =>
      (offlineData?.holidays ?? []).filter(
        (h) => h.semesterId === targetSemId && !h.deletedAt
      ),
    [offlineData?.holidays, targetSemId]
  );

  const occurrences = React.useMemo(
    () =>
      (offlineData?.occurrences ?? []).filter(
        (o) => o.semesterId === targetSemId && !o.deletedAt
      ),
    [offlineData?.occurrences, targetSemId]
  );

  const attendanceRecords = React.useMemo(
    () =>
      (offlineData?.attendanceRecords ?? []).filter(
        (a) => a.semesterId === targetSemId
      ),
    [offlineData?.attendanceRecords, targetSemId]
  );

  const pendingCount = offlineData?.pendingCount ?? 0;

  const conflicts = offlineData?.storedConflicts ?? EMPTY_CONFLICTS;

  React.useEffect(() => {
    if (profile?.theme) {
      setTheme(profile.theme);
    }
  }, [profile?.theme, setTheme]);

  const refreshNotifications = React.useCallback(async () => {
    if (!userId || !isOnline || closingRef.current) return;
    try {
      const res = await accountFetch("/api/notifications");
      if (res.ok) {
        const data = await res.json();
        if (mountedRef.current && Array.isArray(data.notifications)
          && data.notifications.every((item: NotificationItem) => item.userId === userId)) {
          setNotifications(data.notifications);
        }
      }
    } catch { /* Keep current account's notifications on transient failure. */ }
  }, [userId, isOnline, accountFetch]);

  const syncNow = React.useCallback(async (options?: { fresh?: boolean }) => {
    if (!userId || closingRef.current || !mountedRef.current) return;
    if (!navigator.onLine) { setSyncState("offline"); return; }
    if (syncInFlightRef.current && !options?.fresh) return syncInFlightRef.current;
    // A post-save refresh must start after any already-running snapshot request.
    while (syncInFlightRef.current) {
      await syncInFlightRef.current;
    }
    if (!userId || closingRef.current || !mountedRef.current || !navigator.onLine) return;
    const signal = requestControllerRef.current?.signal;
    if (!signal || signal.aborted) return;
    setSyncState("syncing");
    setSyncError(null);
    const task = (async () => {
      try {
        const result = await runSyncCycle(userId, targetSemId ?? undefined, signal);
        if (signal.aborted || !mountedRef.current) return;
        if (result.ok) {
          setSyncState("synced");
          await refreshNotifications();
        } else {
          setSyncState(navigator.onLine ? "sync_failed" : "offline");
          setSyncError(result.error ?? "Sync failed");
          if (result.status === 401 || result.status === 403 || result.status === 409) {
            window.dispatchEvent(new Event(SESSION_EVENT));
          }
        }
      } catch (err) {
        if (!signal.aborted && mountedRef.current) {
          setSyncState(navigator.onLine ? "sync_failed" : "offline");
          setSyncError(err instanceof Error ? err.message : "Sync failed");
        }
      }
    })();
    syncInFlightRef.current = task;
    try { await task; }
    finally { if (syncInFlightRef.current === task) syncInFlightRef.current = null; }
  }, [userId, targetSemId, refreshNotifications]);

  React.useEffect(() => {
    if (!userId || !isOnline) return;
    // Re-run for a changed semester even if a previous request is finishing.
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const previous = syncInFlightRef.current;
      if (previous) await previous;
      if (!cancelled) await syncNow();
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [userId, isOnline, targetSemId, syncNow]);

  React.useEffect(() => {
    if (!userId) return;
    const onVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void syncNow();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [userId, syncNow]);

  const syncRetryCount = React.useRef(0);
  React.useEffect(() => {
    if (!userId || !isOnline) return;
    if (syncState === "synced" && pendingCount === 0) {
      syncRetryCount.current = 0;
      return;
    }
    if (syncState === "syncing" || (pendingCount === 0 && syncState !== "sync_failed")) return;
    // Retry automatically after transient network/server failures, including
    // snapshot refresh failures after all mutations were acknowledged.
    const delay = syncState === "sync_failed"
      ? Math.min(60000, 3000 * 2 ** Math.min(syncRetryCount.current, 5))
      : 1000;
    const timer = window.setTimeout(() => {
      if (document.visibilityState !== "visible" || closingRef.current) return;
      syncRetryCount.current++;
      void syncNow();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [userId, pendingCount, isOnline, syncState, syncNow]);

  // Refresh official schedules while the app remains open, without frequent polling.
  React.useEffect(() => {
    if (!userId || !isOnline) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) void syncNow();
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [userId, isOnline, syncNow]);

  const [officialSyncStatus,setOfficialSyncStatus]=React.useState("waiting");
  const [officialUpdateSequence,setOfficialUpdateSequence]=React.useState(0);
  const [officialRetry,setOfficialRetry]=React.useState(0);
  const officialInFlight=React.useRef(false);
  const retryOfficialSync=React.useCallback(()=>setOfficialRetry(n=>n+1),[]);
  const profileReady=!!profile;
  React.useEffect(()=>{
    if(!userId||!profileReady||!isOnline||pendingCount>0)return;
    let disposed=false,failures=0;
    let timer:number|undefined;
    const controller=new AbortController();
    const schedule=(delay:number)=>{if(!disposed){window.clearTimeout(timer);timer=window.setTimeout(()=>void run(),delay);}};
    async function run(){
      if(disposed||closingRef.current)return;
      if(document.visibilityState!=="visible"||!navigator.onLine||officialInFlight.current){schedule(30000);return;}
      officialInFlight.current=true;setOfficialSyncStatus("checking");
      try{
        if(await getPendingMutationCount(userId!)>0){setOfficialSyncStatus("waiting");schedule(30000);return;}
        const response=await accountFetch("/api/semesters/official-sync",{method:"POST",signal:controller.signal});
        if(!response.ok){if([401,403,409].includes(response.status)){if(!disposed)setOfficialSyncStatus("waiting");return;}throw new Error("Official sync unavailable");}
        const data=await response.json();
        if(disposed)return;
        if(!accountMatches(response.headers.get(ACCOUNT_HEADER),userId!)||!["updated","up_to_date","waiting","conflict"].includes(data.status))throw new Error("Invalid official sync response");
        failures=0;setOfficialSyncStatus(data.status);
        if(data.status==="updated"){await syncNow({fresh:true});if(!disposed)setOfficialUpdateSequence(n=>n+1);}
        schedule(60000);
      }catch{if(!disposed){setOfficialSyncStatus("failed");schedule(officialRetryDelay(++failures));}}
      finally{officialInFlight.current=false;}
    }
    const onVisible=()=>{if(document.visibilityState==="visible"&&navigator.onLine&&!officialInFlight.current)schedule(0);};
    document.addEventListener("visibilitychange",onVisible);
    schedule(0);
    return()=>{disposed=true;controller.abort();window.clearTimeout(timer);document.removeEventListener("visibilitychange",onVisible);};
  },[userId,profileReady,isOnline,pendingCount,officialRetry,accountFetch,syncNow]);

  const saveAttendanceTarget = React.useCallback(async (target: number) => {
    if (!userId || !navigator.onLine) throw new Error("Connect to the internet to save your target.");
    if (!Number.isInteger(target) || target < 1 || target > 100) {
      throw new Error("Enter a whole-number target from 1 to 100.");
    }
    const res = await accountFetch("/api/profile", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ defaultTargetPercent: target }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Failed to save attendance target.");
    if (!accountMatches(res.headers.get(ACCOUNT_HEADER), userId) ||
        data.profile?.authUserId !== userId || data.profile.defaultTargetPercent !== target) {
      throw new Error("Unable to verify the saved target. Refresh and try again.");
    }
    await syncNow({ fresh: true });
    if (!mountedRef.current || requestControllerRef.current?.signal.aborted) return { synced: false };
    // A server save may succeed while pending attendance edits prevent hydration.
    // Confirm the actual local snapshot rather than claiming sync success blindly.
    try {
      const db = getUserOfflineDb(userId);
      const [cachedProfile, cachedSemesters] = await Promise.all([
        db.profiles.get(userId), db.semesters.toArray(),
      ]);
      const active = cachedSemesters.find(s => s.status === "active");
      return { synced: cachedProfile?.defaultTargetPercent === target && (!active || active.targetPercent === target) };
    } catch {
      return { synced: false };
    }
  }, [userId, accountFetch, syncNow]);

  const dismissUndo = React.useCallback(() => setUndoToast(null), []);

  const saveDailyAttendanceEdits = React.useCallback(async (classDate: string, changes: Record<string, { status: AttendanceStatus | "cancelled"; reason?: string }>) => {
    if (!userId || !selectedSemester || closingRef.current || !mountedRef.current) throw new Error("The active semester is not ready.");
    const db = getUserOfflineDb(userId);
    await db.transaction("rw", [db.occurrences, db.attendanceRecords, db.syncQueue], async () => {
      for (const [occurrenceId, change] of Object.entries(changes)) {
        const occ = await db.occurrences.get(occurrenceId);
        if (!occ || occ.userId !== userId || occ.semesterId !== selectedSemester.id || occ.classDate !== classDate || occ.deletedAt || occ.status === "holiday_excluded") throw new Error("The schedule changed. Reopen the editor.");
        if (change.status === "cancelled") {
          if (occ.status !== "cancelled") await queueOccurrenceStatusOffline({ userId, occurrenceId, action: "cancel", reason: change.reason });
        } else {
          if (new Date(occ.endsAtUtc).getTime() > Date.now()) throw new Error("Attendance cannot be changed before the class ends.");
          if (occ.status === "cancelled") await queueOccurrenceStatusOffline({ userId, occurrenceId, action: "restore" });
          const previous = await db.attendanceRecords.where("occurrenceId").equals(occurrenceId).first();
          if ((previous?.status ?? "unmarked") !== change.status) await queueAttendanceMarkOffline({ userId, semesterId: selectedSemester.id, occurrenceId, status: change.status });
        }
      }
    });
    setUndoToast(null);
    setSyncState(navigator.onLine ? "sync_pending" : "saved_local");
    if (navigator.onLine) await syncNow({ fresh: true });
  }, [userId, selectedSemester, syncNow]);

  const markAttendanceAction = React.useCallback(
    async (params: {
      occurrenceId: string;
      status: AttendanceStatus;
      previousStatus?: AttendanceStatus;
      reason?: string;
      allowArchivedCorrection?: boolean;
    }) => {
      if (!userId || !selectedSemester || closingRef.current || !mountedRef.current) return;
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
            if (closingRef.current || !mountedRef.current) return;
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
      if (!userId || !selectedSemester || closingRef.current || !mountedRef.current) return;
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
      if (!userId || closingRef.current || !mountedRef.current) return;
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
            if (closingRef.current || !mountedRef.current) return;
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
      if (!userId || !selectedSemester || closingRef.current || !mountedRef.current) return;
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
      if (!userId || closingRef.current || !mountedRef.current) return;
      if (choice === "keep_mine") {
        // Force overwrite on server without baseVersion check
        const res = await accountFetch("/api/attendance/mark", {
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
      await syncNow();
    },
    [userId, conflicts, syncNow, accountFetch]
  );

  const performLogout = React.useCallback(async (discard = false) => {
    if (!userId || closingRef.current) return;
    if (!navigator.onLine) {
      setLogoutError("Reconnect to securely sign out. Your offline changes have been kept.");
      setLogoutConfirmOpen(true);
      return;
    }
    closingRef.current = true;
    setLogoutBusy(true);
    setLogoutError(null);
    try {
      await syncInFlightRef.current;
      const remaining = await getPendingMutationCount(userId);
      if (remaining > 0 && !discard) {
        setLogoutPendingCount(remaining);
        setLogoutConfirmOpen(true);
        return;
      }
      // Never sign out a different account due to a stale tab.
      const current = await readApplicationSession();
      if (!current || current.id !== userId) {
        notifyAuthSessionChanged();
        return;
      }
      const { error } = await authClient.signOut();
      if (error) throw error;
      // Remove the browser's active push subscription on sign-out; other devices remain unaffected.
      try {
        const registration = await navigator.serviceWorker?.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription) await subscription.unsubscribe();
        for (const notification of await registration?.getNotifications() ?? []) notification.close();
      } catch { console.warn("Signed out; device notification cleanup could not be confirmed."); }
      // Do not erase a newly queued mutation that appeared while signing out.
      // An explicit discard authorizes deletion of this account's local database.
      try {
        if (discard || await getPendingMutationCount(userId) === 0) await clearUserOfflineDb(userId);
      } catch {
        console.warn("Signed out; local offline cleanup could not be confirmed.");
      }
      notifyAuthSessionChanged();
      router.replace("/login");
      router.refresh();
    } catch {
      if (mountedRef.current) {
        setLogoutError("Unable to confirm sign-out. Local data has been kept. Please try again.");
        setLogoutConfirmOpen(true);
      }
    } finally {
      closingRef.current = false;
      if (mountedRef.current) setLogoutBusy(false);
    }
  }, [userId, router]);

  const signOutSafely = React.useCallback(async () => {
    if (!userId || closingRef.current) return;
    const count = await getPendingMutationCount(userId);
    setLogoutPendingCount(count);
    if (count > 0 || !navigator.onLine) {
      setLogoutConfirmOpen(true);
      return;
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
        authError,
        accountFetch,
        isOnline,
        syncState: !isOnline ? "offline" : pendingCount > 0 && syncState === "synced" ? "sync_pending" : syncState,
        syncError,
        officialUpdateSequence,
        officialSyncStatus: !isOnline?"offline":pendingCount>0?"waiting":officialSyncStatus,
        retryOfficialSync,
        pendingCount,
        conflicts,
        profile,
        semesters,
        activeSemester,
        selectedSemester,
        semesterDataReady,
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
        dismissUndo,
        saveDailyAttendanceEdits,
        syncNow,
        saveAttendanceTarget,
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
          {logoutError && <Alert variant="error" className="mt-2">{logoutError}</Alert>}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              disabled={logoutBusy}
              onClick={() => setLogoutConfirmOpen(false)}
            >
              Stay Signed In
            </Button>
            {isOnline && (
              <Button
                variant="primary"
                disabled={logoutBusy}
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
            <Button variant="danger" disabled={logoutBusy || !isOnline} onClick={() => {
              if (window.confirm("Discard all unsynced changes for this account on this device?")) void performLogout(true);
            }}>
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
