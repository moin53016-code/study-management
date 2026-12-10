import { NextResponse } from "next/server";

// Retired endpoint: older clients must not upload images to an AI provider.
export function POST() {
  return NextResponse.json(
    { error: "LOCAL_OCR_REQUIRED", message: "Image import now runs locally. Reload the application to use local OCR." },
    { status: 410, headers: { "Cache-Control": "no-store" } }
  );
}
