export function formatAuthErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const lower = raw.toLowerCase();
  if (
    lower.includes("rate limit") ||
    lower.includes("over_email_send_rate_limit") ||
    lower.includes("too many requests")
  ) {
    return "Too many verification attempts. Please wait a minute before requesting another code.";
  }
  if (
    lower.includes("token has expired") ||
    (lower.includes("otp") && lower.includes("expired"))
  ) {
    return "That verification code has expired. Please request a new 6-digit code.";
  }
  if (lower.includes("invalid login credentials")) {
    return "Incorrect email or password. Double-check your credentials or reset your password.";
  }
  if (lower.includes("email not confirmed")) {
    return "Your email address is not verified yet. Please verify with your email code.";
  }
  if (lower.includes("weak password") || lower.includes("should be at least")) {
    return "Choose a stronger password (at least 8 characters with letters and numbers).";
  }
  if (lower.includes("user already registered")) {
    return "An account with this email already exists. Try signing in instead.";
  }
  return raw || "Authentication failed. Please try again.";
}
