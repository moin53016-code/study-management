"use client";

import * as React from "react";
import Link from "next/link";
import { MailCheck, ArrowLeft, Loader2 } from "lucide-react";

import {
  authClient,
  normalizeEmail,
  readVerificationEmail,
  readVerificationDeadline,
  subscribeVerification,
  rememberVerificationEmail,
  clearVerificationEmail,
  OTP_RESEND_SECONDS,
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
} from "@/components/ui/primitives";

const OTP_LENGTH = 6;

const emptyEmail = () => "";
const noDeadline = () => 0;

const subscribeHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

function emptyDigits(): string[] {
  return Array<string>(OTP_LENGTH).fill("");
}

function maskEmail(email: string): string {
  const separator = email.lastIndexOf("@");

  if (separator <= 0) {
    return "your email address";
  }

  const local = email.slice(0, separator);
  const domain = email.slice(separator + 1);

  if (local.length <= 2) {
    return `${"*".repeat(local.length)}@${domain}`;
  }

  return (
    local[0] +
    "*".repeat(local.length - 2) +
    local[local.length - 1] +
    "@" +
    domain
  );
}

export default function VerifyEmailPage() {
  const hydrated = React.useSyncExternalStore(
    subscribeHydration,
    clientSnapshot,
    serverSnapshot
  );

  const savedEmail = React.useSyncExternalStore(
    subscribeVerification,
    readVerificationEmail,
    emptyEmail
  );

  const email = normalizeEmail(savedEmail);

  const hasEmailContext =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-md space-y-6">

        <div className="text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white font-bold shadow-sm">
            SM
          </div>

          <h1 className="text-2xl font-semibold tracking-tight">
            Study Management
          </h1>
        </div>

        {!hydrated ? (
          <Card>
            <CardContent className="py-12">
              <div className="flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading verification...
              </div>
            </CardContent>
          </Card>
        ) : hasEmailContext ? (
          <VerificationForm
            key={email}
            email={email}
          />
        ) : (
          <Card>
            <CardContent className="space-y-5 py-8">
              <div className="text-center space-y-3">

                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-950/60">
                  <MailCheck className="h-8 w-8 text-indigo-600 dark:text-indigo-400" />
                </div>

                <h2 className="text-xl font-semibold">
                  Verify your email
                </h2>

                <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  Sign in with your unverified email
                  address or create an account to
                  request a verification code.
                </p>
              </div>

              <Link
                href="/login"
                className="flex h-11 w-full items-center justify-center rounded-lg bg-indigo-600 text-sm font-medium text-white hover:bg-indigo-700"
              >
                Back to sign in
              </Link>

              <p className="text-center text-sm text-slate-500 dark:text-slate-400">
                New here?{" "}
                <Link
                  href="/signup"
                  className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Create an account
                </Link>
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function VerificationForm({
  email,
}: {
  email: string;
}) {
  const storedDeadline =
    React.useSyncExternalStore(
      subscribeVerification,
      readVerificationDeadline,
      noDeadline
    );

  const [digits, setDigits] =
    React.useState<string[]>(emptyDigits);

  const [localDeadline, setLocalDeadline] =
    React.useState(0);

  const [now, setNow] =
    React.useState(() => Date.now());

  const [submitting, setSubmitting] =
    React.useState(false);

  const [action, setAction] =
    React.useState<"verify" | "resend" | null>(
      null
    );

  const [error, setError] =
    React.useState<string | null>(null);

  const [info, setInfo] =
    React.useState<string | null>(null);

  const requestInProgress =
    React.useRef(false);

  const inputRefs =
    React.useRef<(HTMLInputElement | null)[]>(
      []
    );

  const otp = digits.join("");

  const complete = digits.every(
    (digit) => /^\d$/.test(digit)
  );

  const deadline = Math.max(
    storedDeadline,
    localDeadline
  );

  const cooldown = Math.max(
    0,
    Math.min(
      OTP_RESEND_SECONDS,
      Math.ceil((deadline - now) / 1000)
    )
  );

  React.useEffect(() => {
    const timer = window.setInterval(
      () => setNow(Date.now()),
      1000
    );

    return () => window.clearInterval(timer);
  }, []);

  React.useEffect(() => {
    if (!submitting) {
      inputRefs.current[0]?.focus();
    }
  }, [submitting]);

  function focusDigit(index: number) {
    const input = inputRefs.current[index];

    input?.focus();
    input?.select();
  }

  function writeDigits(
    startIndex: number,
    rawValue: string
  ) {
    if (submitting || requestInProgress.current) return;

    const numbers = rawValue
      .replace(/\D/g, "")
      .slice(0, OTP_LENGTH);

    if (!numbers) {
      return;
    }

    const start =
      numbers.length === OTP_LENGTH
        ? 0
        : startIndex;

    const next = [...digits];
    for (let i = 0; i < numbers.length && start + i < OTP_LENGTH; i++) {
      next[start + i] = numbers[i];
    }
    setDigits(next);
    setError(null);

    const code = next.join("");
    // Submit only from a completed input event, not from a render/effect.
    // A failed request never automatically retries the same unchanged code.
    if (next.every(digit => /^\d$/.test(digit))) {
      void verifyOtp(code);
      return;
    }

    focusDigit(
      Math.min(
        start + numbers.length,
        OTP_LENGTH - 1
      )
    );
  }

  function handleChange(
    index: number,
    value: string
  ) {
    if (submitting || requestInProgress.current) return;
    if (!value) {
      setDigits((previous) =>
        previous.map((digit, i) =>
          i === index ? "" : digit
        )
      );

      setError(null);
      return;
    }

    writeDigits(index, value);
  }

  function handleKeyDown(
    index: number,
    event: React.KeyboardEvent<HTMLInputElement>
  ) {
    if (submitting || requestInProgress.current) return;
    if (event.key === "Backspace") {
      event.preventDefault();

      setError(null);

      if (digits[index]) {
        setDigits((previous) =>
          previous.map((digit, i) =>
            i === index ? "" : digit
          )
        );
      } else if (index > 0) {
        setDigits((previous) =>
          previous.map((digit, i) =>
            i === index - 1 ? "" : digit
          )
        );

        focusDigit(index - 1);
      }
    }

    if (
      event.key === "ArrowLeft" &&
      index > 0
    ) {
      event.preventDefault();
      focusDigit(index - 1);
    }

    if (
      event.key === "ArrowRight" &&
      index < OTP_LENGTH - 1
    ) {
      event.preventDefault();
      focusDigit(index + 1);
    }
  }

  function handlePaste(
    index: number,
    event: React.ClipboardEvent<HTMLInputElement>
  ) {
    event.preventDefault();

    writeDigits(
      index,
      event.clipboardData.getData("text")
    );
  }

  async function resendOtp() {
    if (
      requestInProgress.current ||
      cooldown > 0
    ) {
      return;
    }

    requestInProgress.current = true;

    setSubmitting(true);
    setAction("resend");
    setError(null);
    setInfo(null);

    try {
      const { error: otpError } =
        await authClient.emailOtp.sendVerificationOtp({
          email,
          type: "email-verification",
        });

      if (otpError) {
        throw otpError;
      }

      rememberVerificationEmail(email);

      setDigits(emptyDigits());

      const currentTime = Date.now();

      setNow(currentTime);

      setLocalDeadline(
        currentTime +
          OTP_RESEND_SECONDS * 1000
      );

      setInfo(
        "If your account requires verification, a new code will be sent to your email."
      );
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      requestInProgress.current = false;
      setSubmitting(false);
      setAction(null);
    }
  }

  async function verifyOtp(code: string) {

    if (requestInProgress.current) {
      return;
    }

    setError(null);

    if (
      !/^\d{6}$/.test(code)
    ) {
      setError(
        "Enter the complete 6-digit verification code."
      );

      return;
    }

    requestInProgress.current = true;

    setSubmitting(true);
    setAction("verify");

    try {
      const { error: verifyError } =
        await authClient.emailOtp.verifyEmail({
          email,
          otp: code,
        });

      if (verifyError) {
        throw verifyError;
      }

      clearVerificationEmail();

      setDigits(emptyDigits());

      notifyAuthSessionChanged();

      window.location.replace("/login");
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      requestInProgress.current = false;
      setSubmitting(false);
      setAction(null);
    }
  }

  return (
    <Card className="shadow-lg shadow-slate-200/40 dark:shadow-black/20">
      <CardContent className="space-y-6 px-5 py-8 sm:px-8">

        <div className="text-center space-y-3">

          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-50 ring-1 ring-indigo-100 dark:bg-indigo-950/60 dark:ring-indigo-900/60">
            <MailCheck className="h-8 w-8 text-indigo-600 dark:text-indigo-400" />
          </div>

          <h2 className="text-2xl font-semibold tracking-tight">
            Verify your email
          </h2>

          <div className="space-y-1">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {deadline > 0
                ? "Verification code sent to"
                : "Verify your email address"}
            </p>

            <p className="break-all text-sm font-semibold text-slate-900 dark:text-slate-100">
              {maskEmail(email)}
            </p>
          </div>

          <p className="text-xs leading-relaxed text-slate-400 dark:text-slate-500">
            Enter your 6-digit code below. Verification starts automatically when all six digits are filled.
            Check your inbox or spam folder.
          </p>
        </div>

        {error && (
          <Alert variant="error">
            {error}
          </Alert>
        )}

        {info && (
          <Alert variant="success">
            {info}
          </Alert>
        )}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void verifyOtp(otp);
          }}
          aria-busy={submitting}
          className="space-y-6"
        >
          <div
            role="group"
            aria-label="Six-digit verification code"
            className="grid grid-cols-6 gap-2 sm:gap-3"
          >
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(element) => {
                  inputRefs.current[index] =
                    element;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={
                  index === 0
                    ? "one-time-code"
                    : "off"
                }
                aria-label={`OTP digit ${index + 1}`}
                aria-invalid={Boolean(error)}
                maxLength={OTP_LENGTH}
                value={digit}
                disabled={submitting}
                onChange={(event) =>
                  handleChange(
                    index,
                    event.target.value
                  )
                }
                onFocus={(event) =>
                  event.target.select()
                }
                onKeyDown={(event) =>
                  handleKeyDown(index, event)
                }
                onPaste={(event) =>
                  handlePaste(index, event)
                }
                placeholder="–"
                className={[
                  "h-12 w-full min-w-0 rounded-xl border",
                  "text-center text-xl font-semibold tabular-nums",
                  "transition-all duration-150",
                  "focus:outline-none focus:ring-2",
                  "focus:border-indigo-500 focus:ring-indigo-500/25",
                  "disabled:opacity-50 disabled:cursor-not-allowed",
                  "placeholder:text-slate-300 dark:placeholder:text-slate-700",
                  "sm:h-14 sm:text-2xl",
                  error
                    ? "border-red-300 dark:border-red-800"
                    : digit
                    ? "border-indigo-400 dark:border-indigo-500/70"
                    : "border-slate-200 dark:border-slate-700",
                  digit
                    ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"
                    : "bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100",
                ].join(" ")}
              />
            ))}
          </div>

          <Button
            type="submit"
            size="lg"
            className="w-full rounded-xl"
            disabled={
              submitting ||
              !complete
            }
          >
            {action === "verify" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verifying...
              </>
            ) : (
              "Verify & Continue"
            )}
          </Button>

          <div className="text-center space-y-2">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Didn&apos;t receive the code?
            </p>

            {cooldown > 0 ? (
              <p
                role="status"
                className="text-sm font-medium text-slate-400 dark:text-slate-500"
              >
                Resend code in{" "}
                <span className="font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                  {String(
                    Math.floor(cooldown / 60)
                  ).padStart(2, "0")}
                  :
                  {String(
                    cooldown % 60
                  ).padStart(2, "0")}
                </span>
              </p>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void resendOtp()}
                className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600 hover:underline disabled:opacity-50 dark:text-indigo-400"
              >
                {action === "resend" && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}

                {action === "resend"
                  ? "Sending..."
                  : "Resend verification code"}
              </button>
            )}
          </div>
        </form>

        <div className="border-t border-slate-100 pt-5 text-center dark:border-slate-800">
          <Link
            href="/login"
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 transition-colors hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to sign in
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}