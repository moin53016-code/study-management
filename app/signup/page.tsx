"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  authClient,
  normalizeEmail,
  rememberVerificationEmail,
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

export default function SignupPage() {
  const router = useRouter();

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] =
    React.useState("");
  const [submitting, setSubmitting] =
    React.useState(false);
  const [error, setError] =
    React.useState<string | null>(null);

  const requestInProgress = React.useRef(false);

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();

    if (requestInProgress.current) return;

    setError(null);

    if (!name.trim()) {
      setError("Enter your full name.");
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

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    requestInProgress.current = true;
    setSubmitting(true);

    try {
      const normalizedEmail =
        normalizeEmail(email);

      const { error: signupError } =
        await authClient.signUp.email({
          name: name.trim(),
          email: normalizedEmail,
          password,
        });

      if (signupError) {
        setError(
          formatAuthErrorMessage(signupError)
        );
        return;
      }

      rememberVerificationEmail(normalizedEmail);

      setPassword("");
      setConfirmPassword("");

      router.push("/verify-email");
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
        <div className="text-center space-y-1.5">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white font-bold text-base">
            SM
          </div>

          <h1 className="text-2xl font-semibold tracking-tight">
            Create your account
          </h1>

          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage your attendance, timetable,
            and semester history.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Get started</CardTitle>

            <CardDescription>
              Create your account and verify
              your email with a one-time code.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {error && (
              <Alert variant="error">
                {error}
              </Alert>
            )}

            <form
              onSubmit={handleSignup}
              className="space-y-3.5"
            >
              <div>
                <FieldLabel htmlFor="signup-name">
                  Full name
                </FieldLabel>

                <Input
                  id="signup-name"
                  autoComplete="name"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) =>
                    setName(e.target.value)
                  }
                  placeholder="Your full name"
                />
              </div>

              <div>
                <FieldLabel htmlFor="signup-email">
                  Email address
                </FieldLabel>

                <Input
                  id="signup-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) =>
                    setEmail(e.target.value)
                  }
                  placeholder="student@college.edu"
                />
              </div>

              <div>
                <FieldLabel htmlFor="signup-password">
                  Password
                </FieldLabel>

                <Input
                  id="signup-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={password}
                  onChange={(e) =>
                    setPassword(e.target.value)
                  }
                  placeholder="At least 8 characters"
                />
              </div>

              <div>
                <FieldLabel htmlFor="signup-confirm">
                  Confirm password
                </FieldLabel>

                <Input
                  id="signup-confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={confirmPassword}
                  onChange={(e) =>
                    setConfirmPassword(e.target.value)
                  }
                  placeholder="Re-enter your password"
                />
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Use a strong, unique password
                of at least 8 characters.
              </p>

              <Button
                type="submit"
                className="w-full"
                disabled={submitting}
              >
                {submitting
                  ? "Creating account..."
                  : "Create account"}
              </Button>
            </form>

            <p className="text-center text-sm text-slate-500 dark:text-slate-400">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Sign in
              </Link>
            </p>

            <p className="text-center text-sm text-slate-500 dark:text-slate-400">
              Need to verify an existing account?{" "}
              <Link
                href="/verify-email"
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Verify email
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}