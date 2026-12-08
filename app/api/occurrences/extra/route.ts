import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { addExtraClass } from "@/lib/db/repositories";
import { extraClassSchema } from "@/lib/validation/schemas";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const parsed = extraClassSchema.parse(await req.json());
    const db = getDb();
    const occurrence = await addExtraClass(db, auth.userId, parsed);
    return NextResponse.json({ occurrence }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
