"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  authClient,
  normalizeEmail,
  readVerificationEmail,
  rememberVerificationEmail,
  clearVerificationEmail,
  OTP_RESEND_SECONDS,
} from "@/lib/auth/client";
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

export default function VerifyEmailPage() {
  const router = useRouter();

  const [email, setEmail] = React.useState("");
  const [otp, setOtp] = React.useState("");
  const [cooldown, setCooldown] =
    React.useState(0);
  const [submitting, setSubmitting] =
    React.useState(false);
  const [error, setError] =
    React.useState<string | null>(null);
  const [info, setInfo] =
    React.useState<string | null>(null);

  const requestInProgress = React.useRef(false);

  React.useEffect(() => {
    const savedEmail = readVerificationEmail();

    if (savedEmail) {
      setEmail(savedEmail);
      setCooldown(OTP_RESEND_SECONDS);
      setInfo(
        "Check your inbox or spam folder for your verification code."
      );
    }
  }, []);

  React.useEffect(() => {
    if (cooldown <= 0) return;

    const timer = setTimeout(() => {
      setCooldown((current) =>
        Math.max(0, current - 1)
      );
    }, 1000);

    return () => clearTimeout(timer);
  }, [cooldown]);

  function getValidEmail(): string | null {
    const normalizedEmail =
      normalizeEmail(email);

    if (
      !normalizedEmail ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        normalizedEmail
      )
    ) {
      setError("Enter a valid email address.");
      return null;
    }

    return normalizedEmail;
  }

  async function resendOtp() {
    if (
      requestInProgress.current ||
      cooldown > 0
    ) {
      return;
    }

    setError(null);
    setInfo(null);

    const normalizedEmail = getValidEmail();

    if (!normalizedEmail) return;

    requestInProgress.current = true;
    setSubmitting(true);

    try {
      const { error: otpError } =
        await authClient.emailOtp.sendVerificationOtp({
          email: normalizedEmail,
          type: "email-verification",
        });

      if (otpError) {
        throw otpError;
      }

      rememberVerificationEmail(
        normalizedEmail
      );

      setOtp("");
      setCooldown(OTP_RESEND_SECONDS);

      setInfo(
        "If your account requires verification, a new code will be sent to your email."
      );
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      requestInProgress.current = false;
      setSubmitting(false);
    }
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();

    if (requestInProgress.current) return;

    setError(null);

    const normalizedEmail = getValidEmail();

    if (!normalizedEmail) return;

    if (!/^\d{6}$/.test(otp)) {
      setError(
        "Enter the complete 6-digit verification code."
      );
      return;
    }

    requestInProgress.current = true;
    setSubmitting(true);

    try {
      const { error: verifyError } =
        await authClient.emailOtp.verifyEmail({
          email: normalizedEmail,
          otp,
        });

      if (verifyError) {
        throw verifyError;
      }

      clearVerificationEmail();
      setOtp("");

      // The login page independently confirms whether
      // Neon created a verified session.
      router.replace("/login");
      router.refresh();
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      requestInProgress.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white font-bold">
            SM
          </div>

          <h1 className="text-2xl font-semibold tracking-tight">
            Verify your email
          </h1>

          <p className="text-sm text-slate-500 dark:text-slate-400">
            Secure your Study Management account
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              Enter verification code
            </CardTitle>

            <CardDescription>
              Enter the 6-digit code sent
              to your email address.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {error && (
              <Alert variant="error">
                {error}
              </Alert>
            )}

            {info && (
              <Alert variant="info">
                {info}
              </Alert>
            )}

            <form
              onSubmit={verifyOtp}
              className="space-y-4"
            >
              <div>
                <FieldLabel htmlFor="verify-email">
                  Email address
                </FieldLabel>

                <Input
                  id="verify-email"
                  type="email"
                  autoComplete="email"
                  required
                  disabled={submitting}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setOtp("");
                    setInfo(null);
                  }}
                  placeholder="student@college.edu"
                />
              </div>

              <div>
                <FieldLabel htmlFor="verify-otp">
                  Verification code
                </FieldLabel>

                <Input
                  id="verify-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  disabled={submitting}
                  value={otp}
                  onChange={(e) =>
                    setOtp(
                      e.target.value
                        .replace(/\D/g, "")
                        .slice(0, 6)
                    )
                  }
                  placeholder="123456"
                  className="tracking-widest text-center text-xl font-semibold"
                />
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={
                  submitting || otp.length !== 6
                }
              >
                {submitting
                  ? "Verifying..."
                  : "Verify & Continue"}
              </Button>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={
                  submitting || cooldown > 0
                }
                onClick={() => void resendOtp()}
              >
                {cooldown > 0
                  ? `Resend code in ${cooldown}s`
                  : "Send / Resend code"}
              </Button>
            </form>

            <p className="text-center text-sm text-slate-500 dark:text-slate-400">
              <Link
                href="/login"
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Back to sign in
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}