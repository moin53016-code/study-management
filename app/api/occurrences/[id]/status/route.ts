import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { cancelOrRestoreOccurrence } from "@/lib/db/repositories";

const bodySchema = z.object({
  action: z.enum(["cancel", "restore"]),
  reason: z.string().trim().max(200).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const parsed = bodySchema.parse(await req.json());
    const db = getDb();
    const occurrence = await cancelOrRestoreOccurrence(
      db,
      auth.userId,
      id,
      parsed.action,
      parsed.reason
    );
    return NextResponse.json({ occurrence });
  } catch (err) {
    return handleApiError(err);
  }
}
