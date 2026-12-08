"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, BellOff, CheckCheck, Info, Send } from "lucide-react";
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
  SelectInput,
} from "@/components/ui/primitives";
import { getOrCreateDeviceId } from "@/lib/offline/db";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function NotificationsPage() {
  const {
    profile,
    notifications,
    pendingCount,
    isOnline,
    syncNow,
    refreshNotifications,
  } = useAppData();

  const [enabled, setEnabled] = React.useState(false);
  const [minutesBefore, setMinutesBefore] = React.useState<5 | 10 | 15 | 30>(10);
  const [quietStart, setQuietStart] = React.useState("");
  const [quietEnd, setQuietEnd] = React.useState("");
  const [isIosNotStandalone, setIsIosNotStandalone] = React.useState(false);
  const [pushSupported, setPushSupported] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [info, setInfo] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (profile) {
      setEnabled(profile.reminderEnabled);
      setMinutesBefore(profile.reminderMinutesBefore);
      setQuietStart(profile.quietHoursStart ?? "");
      setQuietEnd(profile.quietHoursEnd ?? "");
    }
  }, [profile]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const ua = navigator.userAgent || "";
    const isIos =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as unknown as { standalone?: boolean }).standalone);
    setIsIosNotStandalone(isIos && !standalone);

    setPushSupported(
      "Notification" in window &&
        "serviceWorker" in navigator &&
        "PushManager" in window
    );
  }, []);

  async function savePreferences(nextEnabled?: boolean) {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reminderEnabled: nextEnabled ?? enabled,
          reminderMinutesBefore: minutesBefore,
          quietHoursStart: quietStart.trim() || null,
          quietHoursEnd: quietEnd.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to update settings");
      await syncNow();
      setInfo("Reminder preferences saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setBusy(false);
    }
  }

  async function enablePushOnDevice() {
    setError(null);
    setInfo(null);
    if (!pushSupported) {
      setError("Web Push notifications are not supported in this browser.");
      return;
    }
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidKey) {
      setError(
        "VAPID public key is not configured (NEXT_PUBLIC_VAPID_PUBLIC_KEY). Saving preference only."
      );
      await savePreferences(true);
      return;
    }

    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setError(
          "Notification permission was denied. Enable notifications in your browser/OS site settings."
        );
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey) as unknown as BufferSource,
      });
      const raw = sub.toJSON();
      const res = await fetch("/api/reminders/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: getOrCreateDeviceId(),
          endpoint: raw.endpoint,
          keys: raw.keys,
          userAgent: navigator.userAgent.slice(0, 280),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to save subscription");
      setEnabled(true);
      await savePreferences(true);
      setInfo("Class reminders enabled on this device.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not enable push reminders"
      );
    } finally {
      setBusy(false);
    }
  }

  async function disablePushOnDevice() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await fetch("/api/reminders/subscribe", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          });
          await sub.unsubscribe();
        }
      }
      setEnabled(false);
      await savePreferences(false);
      setInfo("Reminders disabled on this device.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to disable reminders"
      );
    } finally {
      setBusy(false);
    }
  }

  async function sendTestNotification() {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      const res = await fetch("/api/reminders/test", { method: "POST" });
      const json = await res.json();
      await refreshNotifications();
      if (!res.ok) {
        setError(json.error ?? "Test notification could not be pushed.");
      } else {
        setInfo(
          `Test notification dispatched to ${json.deliveredDevices} device(s) and added to Notification History.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to send test notification"
      );
    } finally {
      setBusy(false);
    }
  }

  async function markRead(notificationId?: string) {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId }),
    });
    await refreshNotifications();
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Class Reminders &amp; Notifications
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Configure Web Push class reminders, quiet hours, and inspect delivery
          history.
        </p>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {info && <Alert variant="success">{info}</Alert>}

      {pendingCount > 0 && (
        <Alert variant="warning">
          You have {pendingCount} unsynced local change
          {pendingCount === 1 ? "" : "s"}. Offline schedule edits cannot update
          server reminders until synced.
        </Alert>
      )}

      {isIosNotStandalone && (
        <Alert variant="info" title="iPhone / iPad Setup Required">
          On iOS and iPadOS, Web Push notifications only work after installing
          Study Management to your Home Screen: tap{" "}
          <strong>Share → Add to Home Screen</strong>, open the installed app,
          then tap Enable Reminders.
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Reminder Preferences</CardTitle>
            <CardDescription>
              Default reminder is 10 minutes before class.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="rem-mins">Notify before class</FieldLabel>
                <SelectInput
                  id="rem-mins"
                  value={minutesBefore}
                  onChange={(e) =>
                    setMinutesBefore(Number(e.target.value) as 5 | 10 | 15 | 30)
                  }
                >
                  <option value={5}>5 minutes before</option>
                  <option value={10}>10 minutes before (default)</option>
                  <option value={15}>15 minutes before</option>
                  <option value={30}>30 minutes before</option>
                </SelectInput>
              </div>
              <div className="flex items-end">
                <Button
                  variant="outline"
                  disabled={busy || !isOnline}
                  onClick={() => void savePreferences()}
                >
                  Save Timing &amp; Quiet Hours
                </Button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="quiet-start">
                  Quiet hours start (optional)
                </FieldLabel>
                <Input
                  id="quiet-start"
                  type="time"
                  value={quietStart}
                  onChange={(e) => setQuietStart(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="quiet-end">
                  Quiet hours end (optional)
                </FieldLabel>
                <Input
                  id="quiet-end"
                  type="time"
                  value={quietEnd}
                  onChange={(e) => setQuietEnd(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              {!enabled ? (
                <Button
                  disabled={busy || !isOnline}
                  onClick={() => void enablePushOnDevice()}
                >
                  <Bell className="h-4 w-4" />
                  Enable Class Reminders
                </Button>
              ) : (
                <Button
                  variant="outline"
                  disabled={busy || !isOnline}
                  onClick={() => void disablePushOnDevice()}
                >
                  <BellOff className="h-4 w-4" />
                  Disable on This Device
                </Button>
              )}

              <Button
                variant="outline"
                disabled={busy || !isOnline}
                onClick={() => void sendTestNotification()}
              >
                <Send className="h-4 w-4" />
                Send Test Notification
              </Button>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-1 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
              <p className="font-semibold flex items-center gap-1.5">
                <Info className="h-3.5 w-3.5 text-indigo-600" />
                How reminders work &amp; known limitations
              </p>
              <ul className="list-disc pl-4 space-y-0.5">
                <li>
                  Web Push notifications are standard alerts, not a continuously
                  ringing Clock alarm.
                </li>
                <li>
                  Delivery timing depends on your server scheduler interval,
                  internet connectivity, OS battery saver, and Focus/Do Not
                  Disturb settings.
                </li>
                <li>
                  Ended semesters and cancelled/holiday classes automatically
                  stop receiving reminders.
                </li>
              </ul>
            </div>
          </CardContent>
        </Card>

        {/* Notification History */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Notification History</CardTitle>
              <CardDescription>
                Click a notification to open its class date.
              </CardDescription>
            </div>
            {notifications.some((n) => !n.isRead) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void markRead()}
              >
                <CheckCheck className="h-4 w-4" />
                Mark all read
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-2.5 max-h-[420px] overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No notifications yet.
              </p>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-lg border p-3 text-sm transition-colors ${
                    n.isRead
                      ? "border-slate-200 dark:border-slate-800"
                      : "border-indigo-200 bg-indigo-50/40 dark:border-indigo-900/60 dark:bg-indigo-950/30"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{n.title}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        {n.body}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {new Date(n.createdAt).toLocaleString()}
                      </p>
                    </div>
                    {!n.isRead && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void markRead(n.id)}
                      >
                        Mark read
                      </Button>
                    )}
                  </div>
                  {n.classDate && (
                    <Link
                      href={`/today?date=${n.classDate}`}
                      className="inline-block mt-2 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Open schedule for {n.classDate} →
                    </Link>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
