"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/auth/supabase-browser";
import { formatAuthErrorMessage } from "@/lib/auth/errors";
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
import { useAppData } from "@/components/providers/AppDataProvider";

export default function SignupPage() {
  const router = useRouter();
  const { syncNow } = useAppData();
  const [step, setStep] = React.useState<"email" | "otp">("email");
  const [email, setEmail] = React.useState("");
  const [otp, setOtp] = React.useState("");
  const [cooldown, setCooldown] = React.useState(0);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [info, setInfo] = React.useState<string | null>(null);
  const configured = isSupabaseConfigured();

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function sendOtp(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setError(null);
    setInfo(null);
    if (!configured) {
      setError("Supabase Auth is not configured in .env.local.");
      return;
    }
    if (cooldown > 0) return;
    setSubmitting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: otpErr } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          shouldCreateUser: true,
        },
      });
      if (otpErr) {
        setError(formatAuthErrorMessage(otpErr));
        return;
      }
      setStep("otp");
      setCooldown(60);
      setInfo(
        `We sent a 6-digit verification code to ${email.trim()}. Check your inbox or spam folder.`
      );
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: verifyErr } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: otp.trim(),
        type: "email",
      });
      if (verifyErr || !data.session) {
        setError(formatAuthErrorMessage(verifyErr ?? "Invalid verification code."));
        return;
      }
      await syncNow();
      router.replace("/onboarding");
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignup() {
    setError(null);
    if (!configured) {
      setError("Supabase Auth is not configured in .env.local.");
      return;
    }
    const supabase = createSupabaseBrowserClient();
    const { error: oauthErr } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (oauthErr) {
      setError(formatAuthErrorMessage(oauthErr));
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-1.5">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white font-bold text-base">
            SM
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Create your account
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Verify your email with a one-time code or continue with Google
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              {step === "email" ? "Get started" : "Enter verification code"}
            </CardTitle>
            <CardDescription>
              {step === "email"
                ? "Step 1: Verify your email address before setting a password."
                : "Enter the 6-digit OTP sent to your email."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert variant="error">{error}</Alert>}
            {info && <Alert variant="info">{info}</Alert>}

            {step === "email" ? (
              <>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={handleGoogleSignup}
                  disabled={submitting}
                >
                  Continue with Google
                </Button>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                  <span className="mx-3 text-xs uppercase tracking-wider text-slate-400">
                    or email signup
                  </span>
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                </div>

                <form onSubmit={sendOtp} className="space-y-3.5">
                  <div>
                    <FieldLabel htmlFor="signup-email">Email address</FieldLabel>
                    <Input
                      id="signup-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="student@college.edu"
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={submitting}>
                    {submitting ? "Sending code..." : "Send verification code"}
                  </Button>
                </form>
              </>
            ) : (
              <form onSubmit={verifyOtp} className="space-y-3.5">
                <div>
                  <FieldLabel htmlFor="signup-otp">
                    6-digit verification code
                  </FieldLabel>
                  <Input
                    id="signup-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={8}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="123456"
                    className="tracking-widest text-center text-base font-semibold"
                  />
                </div>
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? "Verifying..." : "Verify & Continue"}
                </Button>
                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setStep("email");
                      setOtp("");
                    }}
                    className="text-slate-500 hover:underline"
                  >
                    Change email
                  </button>
                  <button
                    type="button"
                    disabled={cooldown > 0 || submitting}
                    onClick={() => void sendOtp()}
                    className="font-medium text-indigo-600 hover:underline disabled:text-slate-400 disabled:no-underline dark:text-indigo-400"
                  >
                    {cooldown > 0
                      ? `Resend code in ${cooldown}s`
                      : "Resend code"}
                  </button>
                </div>
              </form>
            )}

            <p className="text-center text-sm text-slate-500 dark:text-slate-400">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Sign in
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
