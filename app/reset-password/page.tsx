"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  authClient,
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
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

export default function ResetPasswordPage() {
  const router = useRouter();

  const [token, setToken] =
    React.useState<string | null>(null);
  const [checking, setChecking] =
    React.useState(true);
  const [password, setPassword] =
    React.useState("");
  const [confirm, setConfirm] =
    React.useState("");
  const [submitting, setSubmitting] =
    React.useState(false);
  const [completed, setCompleted] =
    React.useState(false);
  const [error, setError] =
    React.useState<string | null>(null);

  const initialized = React.useRef(false);
  const requestInProgress = React.useRef(false);

  React.useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const url = new URL(window.location.href);

    const resetToken =
      url.searchParams.get("token");

    const resetError =
      url.searchParams.get("error");

    // Remove sensitive query parameters from
    // the visible browser URL after reading them.
    url.searchParams.delete("token");
    url.searchParams.delete("error");

    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + url.search + url.hash
    );

    if (resetError || !resetToken) {
      setError(
        "This password reset link is invalid or expired. Request a new link."
      );
    } else {
      setToken(resetToken);
    }

    setChecking(false);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (
      requestInProgress.current ||
      completed
    ) {
      return;
    }

    setError(null);

    if (!token) {
      setError(
        "Invalid reset link. Request a new password reset email."
      );
      return;
    }

    if (
      password.length < MIN_PASSWORD_LENGTH ||
      password.length > MAX_PASSWORD_LENGTH
    ) {
      setError(
        "Password must contain between 8 and 128 characters."
      );
      return;
    }

    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    requestInProgress.current = true;
    setSubmitting(true);

    try {
      const { error: resetError } =
        await authClient.resetPassword({
          newPassword: password,
          token,
        });

      if (resetError) {
        const code = String(
          resetError.code ?? ""
        ).toUpperCase();

        if (
          code === "INVALID_TOKEN" ||
          code === "TOKEN_EXPIRED" ||
          code === "EXPIRED_TOKEN"
        ) {
          setToken(null);

          setError(
            "This reset link is invalid, expired, or already used. Request a new link."
          );

          return;
        }

        throw resetError;
      }

      setPassword("");
      setConfirm("");
      setToken(null);
      setCompleted(true);

      // Clear any remaining local authentication
      // session after a successful reset.
      try {
        const { error: signOutError } =
          await authClient.signOut();

        if (signOutError) {
          setError(
            "Password reset successfully. Local session cleanup could not be confirmed. Close this browser session before signing in again."
          );
        }
      } catch {
        setError(
          "Password reset successfully. Local session cleanup could not be confirmed."
        );
      }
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
              Choose a new password
            </CardTitle>

            <CardDescription>
              Secure your Study Management account
              with a new password.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {error && (
              <Alert variant="error">
                {error}
              </Alert>
            )}

            {checking ? (
              <p className="text-sm text-slate-500">
                Checking reset link...
              </p>
            ) : completed ? (
              <>
                <Alert variant="success">
                  Your password has been reset.
                  Sign in using your new password.
                </Alert>

                <Button
                  type="button"
                  className="w-full"
                  disabled={submitting}
                  onClick={() =>
                    router.replace("/login")
                  }
                >
                  Back to sign in
                </Button>
              </>
            ) : token ? (
              <form
                onSubmit={handleSubmit}
                className="space-y-3.5"
              >
                <div>
                  <FieldLabel htmlFor="new-pw">
                    New password
                  </FieldLabel>

                  <Input
                    id="new-pw"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                    maxLength={MAX_PASSWORD_LENGTH}
                    value={password}
                    onChange={(e) =>
                      setPassword(e.target.value)
                    }
                  />
                </div>

                <div>
                  <FieldLabel htmlFor="confirm-pw">
                    Confirm password
                  </FieldLabel>

                  <Input
                    id="confirm-pw"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                    maxLength={MAX_PASSWORD_LENGTH}
                    value={confirm}
                    onChange={(e) =>
                      setConfirm(e.target.value)
                    }
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={submitting}
                >
                  {submitting
                    ? "Updating password..."
                    : "Reset password"}
                </Button>
              </form>
            ) : (
              <Link
                href="/forgot-password"
                className="block text-center text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Request a new reset link
              </Link>
            )}

            {!completed && (
              <p className="text-center text-sm">
                <Link
                  href="/login"
                  className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Back to sign in
                </Link>
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}