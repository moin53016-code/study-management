"use client";

import * as React from "react";
import Link from "next/link";
import { authClient, normalizeEmail, readVerificationEmail, readVerificationDeadline, subscribeVerification, rememberVerificationEmail, clearVerificationEmail, OTP_RESEND_SECONDS } from "@/lib/auth/client";
import { notifyAuthSessionChanged } from "@/lib/auth/browser-session";
import { formatAuthErrorMessage } from "@/lib/auth/errors";
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, FieldLabel, Input } from "@/components/ui/primitives";

const emptyEmail = () => "";
const noDeadline = () => 0;

export default function VerifyEmailPage() {
  // useSyncExternalStore provides consistent server/hydration snapshots for browser storage.
  const savedEmail = React.useSyncExternalStore(subscribeVerification, readVerificationEmail, emptyEmail);
  const storedDeadline = React.useSyncExternalStore(subscribeVerification, readVerificationDeadline, noDeadline);
  const [editedEmail, setEditedEmail] = React.useState<string | null>(null);
  const [otp, setOtp] = React.useState("");
  const [localDeadline, setLocalDeadline] = React.useState(0);
  const [now, setNow] = React.useState(() => Date.now());
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [info, setInfo] = React.useState<string | null>(null);
  const requestInProgress = React.useRef(false);
  const email = editedEmail ?? savedEmail;
  const cooldown = Math.max(0, Math.min(OTP_RESEND_SECONDS, Math.ceil((Math.max(localDeadline, storedDeadline) - now) / 1000)));

  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  function validEmail(): string | null {
    const address = normalizeEmail(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) { setError("Enter a valid email address."); return null; }
    return address;
  }

  async function resendOtp() {
    if (requestInProgress.current || cooldown > 0) return;
    setError(null);
    setInfo(null);
    const address = validEmail();
    if (!address) return;
    requestInProgress.current = true;
    setSubmitting(true);
    try {
      const { error: otpError } = await authClient.emailOtp.sendVerificationOtp({ email: address, type: "email-verification" });
      if (otpError) throw otpError;
      rememberVerificationEmail(address);
      setOtp("");
      setNow(Date.now());
      setLocalDeadline(Date.now() + OTP_RESEND_SECONDS * 1000);
      setInfo("If your account requires verification, a new code will be sent to your email.");
    } catch (err) { setError(formatAuthErrorMessage(err)); }
    finally { requestInProgress.current = false; setSubmitting(false); }
  }

  async function verifyOtp(event: React.FormEvent) {
    event.preventDefault();
    if (requestInProgress.current) return;
    setError(null);
    const address = validEmail();
    if (!address) return;
    if (!/^\d{6}$/.test(otp)) { setError("Enter the complete 6-digit verification code."); return; }
    requestInProgress.current = true;
    setSubmitting(true);
    try {
      const { error: verifyError } = await authClient.emailOtp.verifyEmail({ email: address, otp });
      if (verifyError) throw verifyError;
      clearVerificationEmail();
      setOtp("");
      // Login independently verifies the server session; OTP success alone is not authorization.
      notifyAuthSessionChanged();
      window.location.replace("/login");
    } catch (err) { setError(formatAuthErrorMessage(err)); }
    finally { requestInProgress.current = false; setSubmitting(false); }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white font-bold">SM</div>
          <h1 className="text-2xl font-semibold tracking-tight">Verify your email</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Secure your Study Management account</p>
        </div>
        <Card>
          <CardHeader><CardTitle>Enter verification code</CardTitle><CardDescription>Enter the 6-digit code sent to your email address.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert variant="error">{error}</Alert>}
            {info ? <Alert variant="info">{info}</Alert> : savedEmail && editedEmail === null && <Alert variant="info">Check your inbox or spam folder for your verification code. You can request a new code below.</Alert>}
            <form onSubmit={verifyOtp} className="space-y-4">
              <div><FieldLabel htmlFor="verify-email">Email address</FieldLabel><Input id="verify-email" type="email" autoComplete="email" required disabled={submitting} value={email} onChange={e => { setEditedEmail(e.target.value); setOtp(""); setInfo(null); }} placeholder="student@college.edu" /></div>
              <div><FieldLabel htmlFor="verify-otp">Verification code</FieldLabel><Input id="verify-otp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required disabled={submitting} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="123456" className="tracking-widest text-center text-xl font-semibold" /></div>
              <Button type="submit" className="w-full" disabled={submitting || otp.length !== 6}>{submitting ? "Verifying..." : "Verify & Continue"}</Button>
              <Button type="button" variant="outline" className="w-full" disabled={submitting || cooldown > 0} onClick={() => void resendOtp()}>{cooldown > 0 ? `Resend code in ${cooldown}s` : "Send / Resend code"}</Button>
            </form>
            <p className="text-center text-sm text-slate-500 dark:text-slate-400"><Link href="/login" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">Back to sign in</Link></p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
