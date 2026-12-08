"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  authClient,
  AUTH_PREVIEW_ONLY,
  normalizeEmail,
  rememberVerificationEmail,
  isEmailVerificationError,
  getVerifiedNeonUser,
} from "@/lib/auth/client";

import {
  notifyAuthSessionChanged,
} from "@/lib/auth/browser-session";

import {
  formatAuthErrorMessage,
} from "@/lib/auth/errors";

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

export default function LoginPage() {
  const router = useRouter();

  const [email, setEmail] =
    React.useState("");

  const [password, setPassword] =
    React.useState("");

  const [submitting, setSubmitting] =
    React.useState(false);

  const [checking, setChecking] =
    React.useState(true);

  const [error, setError] =
    React.useState<string | null>(null);

  const [verifiedEmail, setVerifiedEmail] =
    React.useState<string | null>(null);

  const requestInProgress =
    React.useRef(false);

  React.useEffect(() => {
    let cancelled = false;

    async function checkSession() {
      try {
        const user =
          await getVerifiedNeonUser();

        if (cancelled || !user) {
          return;
        }

        if (AUTH_PREVIEW_ONLY) {
          setVerifiedEmail(user.email);
        } else {
          router.replace("/today");
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            formatAuthErrorMessage(err)
          );
        }
      } finally {
        if (!cancelled) {
          setChecking(false);
        }
      }
    }

    void checkSession();

    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handlePasswordLogin(
    event: React.FormEvent
  ) {
    event.preventDefault();

    if (requestInProgress.current) {
      return;
    }

    requestInProgress.current = true;

    setSubmitting(true);
    setError(null);

    const address = normalizeEmail(email);

    try {
      const { error: authError } =
        await authClient.signIn.email({
          email: address,
          password,
          rememberMe: true,
        });

      if (authError) {
        if (
          isEmailVerificationError(authError)
        ) {
          rememberVerificationEmail(
            address,
            false
          );

          setPassword("");

          router.push("/verify-email");

          return;
        }

        throw authError;
      }

      const user =
        await getVerifiedNeonUser();

      if (
        !user ||
        normalizeEmail(user.email) !== address
      ) {
        setError(
          "Unable to confirm your verified session. Verify your email and try again."
        );

        return;
      }

      setPassword("");

      notifyAuthSessionChanged();

      if (AUTH_PREVIEW_ONLY) {
        setVerifiedEmail(user.email);
      } else {
        window.location.replace("/today");
      }
    } catch (err) {
      setError(
        formatAuthErrorMessage(err)
      );
    } finally {
      requestInProgress.current = false;
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    if (requestInProgress.current) {
      return;
    }

    requestInProgress.current = true;

    setSubmitting(true);
    setError(null);

    try {
      const { error: signOutError } =
        await authClient.signOut();

      if (signOutError) {
        throw signOutError;
      }

      notifyAuthSessionChanged();

      setVerifiedEmail(null);
      setPassword("");
    } catch (err) {
      setError(
        formatAuthErrorMessage(err)
      );
    } finally {
      requestInProgress.current = false;
      setSubmitting(false);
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
            Study Management
          </h1>

          <p className="text-sm text-slate-500 dark:text-slate-400">
            Sign in to view your timetable,
            attendance, and semester history
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              {verifiedEmail
                ? "Authentication successful"
                : "Welcome back"}
            </CardTitle>

            <CardDescription>
              {verifiedEmail
                ? "Your server-verified Neon Auth session is available."
                : "Use your email and password to sign in."}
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
                Checking your session...
              </p>
            ) : verifiedEmail ? (
              <>
                <Alert variant="success">
                  Signed in as{" "}
                  <strong>
                    {verifiedEmail}
                  </strong>.
                </Alert>

                {AUTH_PREVIEW_ONLY && (
                  <Alert variant="info">
                    Authentication testing is active.
                    Dashboard access will be enabled
                    after application verification.
                  </Alert>
                )}

                <Button
                  type="button"
                  className="w-full"
                  onClick={handleSignOut}
                  disabled={submitting}
                >
                  {submitting
                    ? "Signing out..."
                    : "Sign out"}
                </Button>
              </>
            ) : (
              <>
                <form
                  onSubmit={handlePasswordLogin}
                  className="space-y-3.5"
                >
                  <div>
                    <FieldLabel htmlFor="login-email">
                      Email address
                    </FieldLabel>

                    <Input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      disabled={submitting}
                      onChange={(e) =>
                        setEmail(e.target.value)
                      }
                      placeholder="student@college.edu"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">

                      <FieldLabel
                        htmlFor="login-password"
                        className="mb-0"
                      >
                        Password
                      </FieldLabel>

                      <Link
                        href="/forgot-password"
                        className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        Forgot password?
                      </Link>
                    </div>

                    <Input
                      id="login-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      disabled={submitting}
                      onChange={(e) =>
                        setPassword(e.target.value)
                      }
                      placeholder="••••••••"
                    />
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={submitting}
                  >
                    {submitting
                      ? "Signing in..."
                      : "Sign in"}
                  </Button>
                </form>

                <p className="text-center text-sm text-slate-500 dark:text-slate-400">
                  Haven&apos;t verified your email?{" "}

                  <Link
                    href="/verify-email"
                    className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Verify email
                  </Link>
                </p>

                <p className="text-center text-sm text-slate-500 dark:text-slate-400">
                  New to Study Management?{" "}

                  <Link
                    href="/signup"
                    className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Create an account
                  </Link>
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}