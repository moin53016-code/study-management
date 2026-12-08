import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";

/**
 * Supabase Auth "Send Email" HTTPS Hook endpoint backed by Resend.
 * Configure in Supabase Dashboard -> Authentication -> Hooks -> Send Email Hook.
 * Verifies Standard Webhooks HMAC signature when SUPABASE_SEND_EMAIL_HOOK_SECRET is set.
 */
function verifyWebhookSignature(
  rawBody: string,
  headers: Headers,
  secret: string
): boolean {
  const sigHeader = headers.get("webhook-signature");
  const msgId = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  if (!sigHeader || !msgId || !timestamp) return false;

  const cleanSecret = secret.replace(/^v1,whsec_/, "").replace(/^whsec_/, "");
  const secretBytes = Buffer.from(cleanSecret, "base64");
  const signedContent = `${msgId}.${timestamp}.${rawBody}`;
  const expectedSig = crypto
    .createHmac("sha256", secretBytes)
    .update(signedContent)
    .digest("base64");

  const providedSigs = sigHeader.split(" ").map((part) => part.replace(/^v1,/, ""));
  return providedSigs.some((sig) => {
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}

export async function POST(req: NextRequest) {
  const resendKey = process.env.RESEND_API_KEY;
  const fromEmail =
    process.env.RESEND_FROM_EMAIL ?? "Study Management <no-reply@example.com>";
  const hookSecret = process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET;

  if (!resendKey) {
    return NextResponse.json(
      { error: "RESEND_API_KEY is not configured" },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  if (hookSecret && !verifyWebhookSignature(rawBody, req.headers, hookSecret)) {
    return NextResponse.json(
      { error: "Invalid email hook signature" },
      { status: 401 }
    );
  }

  const payload = JSON.parse(rawBody) as {
    user?: { email?: string };
    email_data?: {
      token?: string;
      email_action_type?: string;
      redirect_to?: string;
      site_url?: string;
      token_hash?: string;
    };
  };

  const toEmail = payload.user?.email;
  const emailData = payload.email_data;
  if (!toEmail || !emailData) {
    return NextResponse.json({ error: "Invalid hook payload" }, { status: 400 });
  }

  const resend = new Resend(resendKey);
  const action = emailData.email_action_type ?? "signup";
  const otp = emailData.token ?? "";

  let subject = "Your Study Management verification code";
  let html = `<p>Your Study Management verification code is:</p><h2 style="letter-spacing:4px;font-family:sans-serif;">${otp}</h2><p>This code expires shortly. If you did not request this, you can safely ignore this email.</p>`;

  if (action === "recovery") {
    const resetLink = emailData.redirect_to
      ? `${emailData.redirect_to}?token_hash=${encodeURIComponent(emailData.token_hash ?? "")}&type=recovery`
      : "";
    subject = "Reset your Study Management password";
    html = `<p>Use this verification code or link to reset your password:</p>${
      otp ? `<h2 style="letter-spacing:4px;font-family:sans-serif;">${otp}</h2>` : ""
    }${resetLink ? `<p><a href="${resetLink}">Reset Password</a></p>` : ""}`;
  }

  const { error } = await resend.emails.send({
    from: fromEmail,
    to: [toEmail],
    subject,
    html,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
