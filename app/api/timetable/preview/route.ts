import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { previewTimetableReconciliation } from "@/lib/db/repositories";
import { dateStringSchema } from "@/lib/validation/schemas";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const semesterId = req.nextUrl.searchParams.get("semesterId");
    const effectiveFrom = req.nextUrl.searchParams.get("effectiveFrom");
    if (!semesterId || !effectiveFrom) {
      return NextResponse.json(
        { error: "semesterId and effectiveFrom are required" },
        { status: 400 }
      );
    }
    const validDate = dateStringSchema.parse(effectiveFrom);
    const db = getDb();
    const preview = await previewTimetableReconciliation(
      db,
      auth.userId,
      semesterId,
      validDate
    );
    return NextResponse.json(preview);
  } catch (err) {
    return handleApiError(err);
  }
}
