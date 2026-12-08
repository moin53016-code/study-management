"use client";

import * as React from "react";
import Link from "next/link";
import {
  authClient,
  normalizeEmail,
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

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [cooldown, setCooldown] =
    React.useState(0);
  const [submitting, setSubmitting] =
    React.useState(false);
  const [error, setError] =
    React.useState<string | null>(null);
  const [sent, setSent] = React.useState(false);

  const requestInProgress = React.useRef(false);

  React.useEffect(() => {
    if (cooldown <= 0) return;

    const timer = setTimeout(() => {
      setCooldown((current) =>
        Math.max(0, current - 1)
      );
    }, 1000);

    return () => clearTimeout(timer);
  }, [cooldown]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (
      requestInProgress.current ||
      cooldown > 0
    ) {
      return;
    }

    setError(null);
    setSent(false);

    requestInProgress.current = true;
    setSubmitting(true);

    try {
      const { error: resetError } =
        await authClient.requestPasswordReset({
          email: normalizeEmail(email),
          redirectTo:
            `${window.location.origin}/reset-password`,
        });

      if (resetError) {
        const code = String(
          resetError.code ?? ""
        ).toUpperCase();

        // Do not disclose whether an account exists.
        if (
          code !== "USER_NOT_FOUND" &&
          code !== "EMAIL_NOT_FOUND"
        ) {
          throw resetError;
        }
      }

      setSent(true);
      setCooldown(OTP_RESEND_SECONDS);
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      requestInProgress.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-md">
        <Card>
          <CardHeader>
            <CardTitle>
              Reset your password
            </CardTitle>

            <CardDescription>
              Enter your account email to
              request password reset instructions.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {error && (
              <Alert variant="error">
                {error}
              </Alert>
            )}

            {sent && (
              <Alert variant="success">
                If an account exists with this
                email address, you will receive
                a password reset link. Check
                your inbox and spam folder.
              </Alert>
            )}

            <form
              onSubmit={handleSubmit}
              className="space-y-3.5"
            >
              <div>
                <FieldLabel htmlFor="reset-email">
                  Email address
                </FieldLabel>

                <Input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  required
                  disabled={submitting}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setSent(false);
                  }}
                  placeholder="student@college.edu"
                />
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={
                  submitting || cooldown > 0
                }
              >
                {submitting
                  ? "Sending..."
                  : cooldown > 0
                    ? `Wait ${cooldown}s to resend`
                    : "Send reset link"}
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