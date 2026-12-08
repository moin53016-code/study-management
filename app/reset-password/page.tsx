"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } from "@/lib/auth/client";
import { notifyAuthSessionChanged } from "@/lib/auth/browser-session";
import { formatAuthErrorMessage } from "@/lib/auth/errors";
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, FieldLabel, Input } from "@/components/ui/primitives";

// Wait for hydration before reading the browser-only reset URL.
const subscribeHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

function readResetLink() {
  const url = new URL(window.location.href);
  const token = url.searchParams.get("token");
  return url.searchParams.has("error") || !token ? null : token;
}

export default function ResetPasswordPage() {
  const hydrated = React.useSyncExternalStore(subscribeHydration, clientSnapshot, serverSnapshot);
  if (!hydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
        <Card className="w-full max-w-md">
          <CardHeader><CardTitle>Choose a new password</CardTitle></CardHeader>
          <CardContent><p className="text-sm text-slate-500">Checking reset link...</p></CardContent>
        </Card>
      </div>
    );
  }
  return <ResetPasswordForm />;
}

function ResetPasswordForm() {
  const router = useRouter();
  const [initialToken] = React.useState(readResetLink);
  const [token, setToken] = React.useState(initialToken);
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [completed, setCompleted] = React.useState(false);
  const [error, setError] = React.useState<string | null>(() => initialToken ? null : "This password reset link is invalid or expired. Request a new link.");
  const requestInProgress = React.useRef(false);

  React.useEffect(() => {
    // Keep the token only in component memory; scrub the URL after reading it.
    const url = new URL(window.location.href);
    if (!url.searchParams.has("token") && !url.searchParams.has("error")) return;
    url.searchParams.delete("token");
    url.searchParams.delete("error");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (requestInProgress.current || completed) return;
    setError(null);
    if (!token) { setError("Invalid reset link. Request a new password reset email."); return; }
    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) { setError("Password must contain between 8 and 128 characters."); return; }
    if (password !== confirm) { setError("Passwords do not match."); return; }
    requestInProgress.current = true;
    setSubmitting(true);
    try {
      const { error: resetError } = await authClient.resetPassword({ newPassword: password, token });
      if (resetError) {
        const code = String(resetError.code ?? "").toUpperCase();
        if (["INVALID_TOKEN", "TOKEN_EXPIRED", "EXPIRED_TOKEN"].includes(code)) {
          setToken(null);
          setError("This reset link is invalid, expired, or already used. Request a new link.");
          return;
        }
        throw resetError;
      }
      setPassword(""); setConfirm(""); setToken(null); setCompleted(true);
      // Neon must enforce server-side all-session revocation. Broadcast a local recheck.
      // Do not sign out an unrelated account that happened to be signed in in this browser.
      notifyAuthSessionChanged();
    } catch (err) { setError(formatAuthErrorMessage(err)); }
    finally { requestInProgress.current = false; setSubmitting(false); }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-md">
        <Card>
          <CardHeader><CardTitle>Choose a new password</CardTitle><CardDescription>Secure your Study Management account with a new password.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert variant="error">{error}</Alert>}
            {completed ? <>
              <Alert variant="success">Your password has been reset. Sign in using your new password.</Alert>
              <Button type="button" className="w-full" onClick={() => router.replace("/login")}>Back to sign in</Button>
            </> : token ? <form onSubmit={handleSubmit} className="space-y-3.5">
              <div><FieldLabel htmlFor="new-pw">New password</FieldLabel><Input id="new-pw" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_LENGTH} disabled={submitting} value={password} onChange={e => setPassword(e.target.value)} /></div>
              <div><FieldLabel htmlFor="confirm-pw">Confirm password</FieldLabel><Input id="confirm-pw" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_LENGTH} disabled={submitting} value={confirm} onChange={e => setConfirm(e.target.value)} /></div>
              <Button type="submit" className="w-full" disabled={submitting}>{submitting ? "Updating password..." : "Reset password"}</Button>
            </form> : <Link href="/forgot-password" className="block text-center text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">Request a new reset link</Link>}
            {!completed && <p className="text-center text-sm"><Link href="/login" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">Back to sign in</Link></p>}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
