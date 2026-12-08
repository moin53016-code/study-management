"use client";

import * as React from "react";
import Link from "next/link";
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

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [cooldown, setCooldown] = React.useState(0);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState(false);

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isSupabaseConfigured()) {
      setError("Supabase Auth is not configured in .env.local.");
      return;
    }
    setSubmitting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: `${window.location.origin}/reset-password`,
        }
      );
      if (resetErr) {
        setError(formatAuthErrorMessage(resetErr));
        return;
      }
      setSent(true);
      setCooldown(60);
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-md">
        <Card>
          <CardHeader>
            <CardTitle>Reset your password</CardTitle>
            <CardDescription>
              Enter your account email and we will send password reset
              instructions.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert variant="error">{error}</Alert>}
            {sent && (
              <Alert variant="success">
                Check <strong>{email}</strong> for your password reset link.
              </Alert>
            )}
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <FieldLabel htmlFor="reset-email">Email address</FieldLabel>
                <Input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@college.edu"
                />
              </div>
              <Button
                type="submit"
                className="w-full"
                disabled={submitting || cooldown > 0}
              >
                {cooldown > 0
                  ? `Wait ${cooldown}s to resend`
                  : submitting
                  ? "Sending..."
                  : "Send reset link"}
              </Button>
            </form>
            <p className="text-center text-sm text-slate-500">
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
