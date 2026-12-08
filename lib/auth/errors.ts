interface AuthErrorDetails {
  message: string;
  code: string;
  status?: number;
}

function extractAuthError(
  error: unknown
): AuthErrorDetails {
  if (typeof error === "string") {
    return {
      message: error,
      code: "",
    };
  }

  if (
    error &&
    typeof error === "object"
  ) {
    const record =
      error as Record<string, unknown>;

    const status =
      record.status ?? record.statusCode;

    return {
      message:
        typeof record.message === "string"
          ? record.message
          : "",

      code:
        typeof record.code === "string"
          ? record.code.toUpperCase()
          : "",

      status:
        typeof status === "number"
          ? status
          : undefined,
    };
  }

  return {
    message: "",
    code: "",
  };
}

export function formatAuthErrorMessage(
  error: unknown
): string {
  const { message, code, status } =
    extractAuthError(error);

  const lower = message.toLowerCase();

  // Rate limiting
  if (
    status === 429 ||
    code === "TOO_MANY_REQUESTS" ||
    code === "RATE_LIMIT_EXCEEDED" ||
    lower.includes("rate limit") ||
    lower.includes("over_email_send_rate_limit") ||
    lower.includes("too many requests")
  ) {
    return "Too many verification attempts. Please wait a minute before requesting another code.";
  }

  // Expired verification code
  if (
    code === "OTP_EXPIRED" ||
    code === "TOKEN_EXPIRED" ||
    lower.includes("token has expired") ||
    lower.includes("code has expired") ||
    (
      lower.includes("otp") &&
      lower.includes("expired")
    )
  ) {
    return "That verification code has expired. Please request a new 6-digit code.";
  }

  // Invalid verification code
  if (
    code === "INVALID_OTP" ||
    code === "INVALID_CODE" ||
    lower.includes("invalid otp") ||
    lower.includes("invalid verification code")
  ) {
    return "Incorrect verification code. Check the code and try again.";
  }

  // Verification attempt limit
  if (
    code === "TOO_MANY_ATTEMPTS" ||
    lower.includes("too many attempts")
  ) {
    return "Too many incorrect attempts. Please request a new verification code.";
  }

  // Incorrect credentials
  if (
    code === "INVALID_EMAIL_OR_PASSWORD" ||
    code === "INVALID_PASSWORD" ||
    lower.includes("invalid login credentials") ||
    lower.includes("invalid email or password") ||
    lower.includes("incorrect password")
  ) {
    return "Incorrect email or password. Double-check your credentials or reset your password.";
  }

  // Email verification
  if (
    code === "EMAIL_NOT_VERIFIED" ||
    code === "EMAIL_NOT_CONFIRMED" ||
    lower.includes("email not confirmed") ||
    lower.includes("email not verified")
  ) {
    return "Your email address is not verified yet. Please verify with your email code.";
  }

  // Password requirements
  if (
    code === "PASSWORD_TOO_SHORT" ||
    code === "WEAK_PASSWORD" ||
    lower.includes("weak password") ||
    lower.includes("password too short") ||
    lower.includes("should be at least")
  ) {
    return "Choose a stronger password (at least 8 characters with letters and numbers).";
  }

  if (code === "PASSWORD_TOO_LONG") {
    return "Your password is too long. Please choose a shorter password.";
  }

  // Duplicate registration
  if (
    code === "USER_ALREADY_EXISTS" ||
    code === "USER_ALREADY_REGISTERED" ||
    lower.includes("user already registered") ||
    lower.includes("user already exists")
  ) {
    return "An account with this email already exists. Try signing in instead.";
  }

  // Invalid email address
  if (
    code === "INVALID_EMAIL" ||
    lower.includes("invalid email address")
  ) {
    return "Enter a valid email address.";
  }

  // Expired or missing session
  if (
    code === "SESSION_EXPIRED" ||
    code === "INVALID_SESSION" ||
    code === "UNAUTHORIZED" ||
    status === 401
  ) {
    return "Your session has expired. Please sign in again.";
  }

  // Network errors
  if (
    lower.includes("failed to fetch") ||
    lower.includes("network error") ||
    lower.includes("network request failed") ||
    lower.includes("fetch failed")
  ) {
    return "Unable to connect to the authentication service. Check your internet connection and try again.";
  }

  // Authentication service unavailable
  if (
    code === "AUTH_UNAVAILABLE" ||
    code === "AUTH_UNCONFIGURED" ||
    (status !== undefined && status >= 500)
  ) {
    return "Authentication service is temporarily unavailable. Please try again later.";
  }

  // Never expose raw upstream errors or technical details.
  return "Authentication failed. Please try again.";
}