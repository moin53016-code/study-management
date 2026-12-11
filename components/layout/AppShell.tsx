"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";

import {
  AlertCircle,
  Bell,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CheckCircle2,
  ClipboardCheck,
  CloudOff,
  FolderArchive,
  History,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  Settings,
  User,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { DEACTIVATED_MESSAGE } from "@/lib/auth/browser-session";
import { useAppData } from "@/components/providers/AppDataProvider";

const PRIMARY_NAV = [
  {
    href: "/today",
    label: "Today",
    Icon: LayoutDashboard,
  },
  {
    href: "/timetable",
    label: "Timetable",
    Icon: CalendarDays,
  },
  {
    href: "/schedule",
    label: "Schedule",
    Icon: CalendarClock,
  },
  {
    href: "/attendance",
    label: "Attendance",
    Icon: ClipboardCheck,
  },
  {
    href: "/history",
    label: "History",
    Icon: History,
  },
];

const SECONDARY_NAV = [
  {
    href: "/semesters",
    label: "Semesters",
    Icon: FolderArchive,
  },
  {
    href: "/holidays",
    label: "Holidays",
    Icon: CalendarOff,
  },
  {
    href: "/notifications",
    label: "Notifications",
    Icon: Bell,
  },
  {
    href: "/settings",
    label: "Settings",
    Icon: Settings,
  },
];

export function SyncStatusBadge() {
  const {
    syncState,
    pendingCount,
    syncNow,
    syncError,
  } = useAppData();

  const meta = {
    offline: {
      label:
        pendingCount > 0
          ? `Offline (${pendingCount} queued)`
          : "Offline",
      classes:
        "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
      Icon: CloudOff,
    },
    saved_local: {
      label: `Saved on device (${pendingCount})`,
      classes:
        "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
      Icon: CloudOff,
    },
    sync_pending: {
      label: `Sync pending (${pendingCount})`,
      classes:
        "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
      Icon: RefreshCw,
    },
    syncing: {
      label: "Syncing...",
      classes:
        "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800",
      Icon: RefreshCw,
    },
    synced: {
      label: "Synced",
      classes:
        "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
      Icon: CheckCircle2,
    },
    sync_failed: {
      label: "Sync failed — Retry",
      classes:
        "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800",
      Icon: AlertCircle,
    },
  }[syncState];

  const { label, classes, Icon } = meta;

  return (
    <button
      type="button"
      onClick={() => void syncNow()}
      title={syncError ?? "Click to sync now"}
      aria-label={`Sync status: ${label}. Click to sync now.`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
        classes
      )}
    >
      <Icon
        className={cn(
          "h-3.5 w-3.5 shrink-0",
          syncState === "syncing" && "animate-spin"
        )}
        aria-hidden="true"
      />

      <span className="hidden sm:inline">
        {label}
      </span>

      <span className="sm:hidden">
        {syncState === "synced"
          ? "Synced"
          : syncState === "offline"
          ? "Offline"
          : pendingCount > 0
          ? `${pendingCount}`
          : syncState === "sync_failed"
          ? "Retry"
          : syncState === "syncing"
          ? "Syncing"
          : "Saved"}
      </span>
    </button>
  );
}

export function AppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const {
    userId,
    authEmail,
    loading,
    authError,
    syncError,
    syncNow,
    profile,
    unreadNotificationCount,
    signOutSafely,
  } = useAppData();

  // Existing authentication and onboarding guards.

  React.useEffect(() => {
    if (loading || authError) return;

    if (!userId) {
      router.replace("/login");
      return;
    }

    if (
      profile &&
      profile.onboardingStep !== "completed"
    ) {
      router.replace("/onboarding");
    }
  }, [
    loading,
    authError,
    userId,
    profile,
    router,
  ]);

  if (authError === DEACTIVATED_MESSAGE) {
    return (
      <main className="min-h-screen flex items-center justify-center px-4">
        <div className="max-w-md space-y-4 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-red-600" aria-hidden="true" />
          <h1 className="text-xl font-semibold">Account deactivated</h1>
          <p role="alert">{authError} Contact your college administrator to restore access.</p>
          <p className="text-sm text-slate-500">Your saved attendance has not been deleted.</p>
          <button type="button" className="rounded-lg bg-indigo-600 px-4 py-2 text-white" onClick={() => window.location.reload()}>Check account status</button>
          <Link href="/login" className="block text-sm underline">Back to sign in</Link>
        </div>
      </main>
    );
  }
  if (
    authError ||
    (!loading && userId && !profile && syncError)
  ) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="max-w-md space-y-3 text-center">
          <p
            role="alert"
            className="text-sm text-red-600 dark:text-red-400"
          >
            {authError ?? syncError}
          </p>

          <button
            type="button"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white"
            onClick={() =>
              authError
                ? window.location.reload()
                : void syncNow()
            }
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (
    loading ||
    !userId ||
    !profile ||
    profile.onboardingStep !== "completed"
  ) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <RefreshCw className="h-4 w-4 animate-spin text-indigo-600" />

          <span>
            Loading Study Management...
          </span>
        </div>
      </div>
    );
  }

  const initials = (
    profile.displayName ||
    authEmail ||
    "S"
  )
    .slice(0, 2)
    .toUpperCase();

  function isActive(href: string) {
    return (
      pathname === href ||
      pathname.startsWith(`${href}/`)
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop sidebar */}

      <aside
        aria-label="Primary navigation"
        className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Application branding */}

        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-sm font-semibold text-white">
            SM
          </div>

          <div className="min-w-0">
            <p className="text-sm font-semibold leading-none">
              Study Management
            </p>

            <p className="mt-1 max-w-[160px] truncate text-[11px] text-slate-500 dark:text-slate-400">
              {profile.college || "Student Workspace"}
            </p>
          </div>
        </div>

        {/* Sidebar navigation */}

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Daily
          </p>

          {PRIMARY_NAV.map(({ href, label, Icon }) => {
            const active = isActive(href);

            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                  active
                    ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                )}
              >
                <Icon
                  className="h-4 w-4 shrink-0"
                  aria-hidden="true"
                />

                <span>{label}</span>
              </Link>
            );
          })}

          <p className="px-3 pt-5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Manage
          </p>

          {SECONDARY_NAV.map(({ href, label, Icon }) => {
            const active = isActive(href);

            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                  active
                    ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                )}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className="h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />

                  <span>{label}</span>
                </span>

                {href === "/notifications" &&
                  unreadNotificationCount > 0 && (
                    <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {unreadNotificationCount}
                    </span>
                  )}
              </Link>
            );
          })}
        </nav>

        {/* Sign out */}

        <div className="border-t border-slate-200 p-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => void signOutSafely()}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <LogOut
              className="h-4 w-4 shrink-0"
              aria-hidden="true"
            />

            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main content */}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Top header */}

        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur-sm sm:px-4 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-2 lg:hidden">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-xs font-semibold text-white">
              SM
            </div>

            <span className="truncate text-xs font-semibold sm:text-sm">
              Study Management
            </span>
          </div>

          <div className="hidden min-w-0 truncate text-sm text-slate-500 dark:text-slate-400 lg:block">
            {profile.course ||
              "Personal Attendance & Timetable"}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
            <SyncStatusBadge />

            <Link
              href="/notifications"
              aria-label={`Notifications (${unreadNotificationCount} unread)`}
              className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Bell
                className="h-4 w-4"
                aria-hidden="true"
              />

              {unreadNotificationCount > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-indigo-600" />
              )}
            </Link>

            {/* Profile menu */}

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-label="Open profile and navigation menu"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
                >
                  {initials}
                </button>
              </DropdownMenu.Trigger>

              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={8}
                  className="z-50 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="mb-1 border-b border-slate-100 px-2.5 py-2 dark:border-slate-800">
                    <p className="truncate text-xs font-semibold">
                      {profile.displayName || "Student"}
                    </p>

                    <p className="truncate text-[11px] text-slate-500">
                      {authEmail}
                    </p>
                  </div>

                  <DropdownMenu.Item asChild>
                    <Link
                      href="/semesters"
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-700 outline-none hover:bg-slate-100 focus:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus:bg-slate-800"
                    >
                      <FolderArchive className="h-4 w-4" />
                      Semesters &amp; Reports
                    </Link>
                  </DropdownMenu.Item>

                  <DropdownMenu.Item asChild>
                    <Link
                      href="/holidays"
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-700 outline-none hover:bg-slate-100 focus:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus:bg-slate-800"
                    >
                      <CalendarOff className="h-4 w-4" />
                      Holidays &amp; Weekly Offs
                    </Link>
                  </DropdownMenu.Item>

                  <DropdownMenu.Item asChild>
                    <Link
                      href="/settings"
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-700 outline-none hover:bg-slate-100 focus:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus:bg-slate-800"
                    >
                      <User className="h-4 w-4" />
                      Profile &amp; Settings
                    </Link>
                  </DropdownMenu.Item>

                  <DropdownMenu.Separator className="my-1 h-px bg-slate-100 dark:bg-slate-800" />

                  <DropdownMenu.Item
                    onSelect={() => void signOutSafely()}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-red-600 outline-none hover:bg-red-50 focus:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 dark:focus:bg-red-950/40"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign out
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </header>

        {/* Main workspace */}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 sm:px-6 lg:pb-8">
          {children}
        </main>

        {/* Mobile bottom navigation: five equal sections */}

        <nav
          aria-label="Mobile navigation"
          className="no-print fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-5 items-center border-t border-slate-200 bg-white/95 px-1 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 lg:hidden"
        >
          {PRIMARY_NAV.map(({ href, label, Icon }) => {
            const active = isActive(href);

            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1.5 text-[10px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:text-[11px]",
                  active
                    ? "text-indigo-600 dark:text-indigo-400"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                <Icon
                  className="h-5 w-5 shrink-0"
                  aria-hidden="true"
                />

                <span className="max-w-full truncate">
                  {label}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}