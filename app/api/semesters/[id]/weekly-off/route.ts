import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { updateWeeklyOffDays } from "@/lib/db/repositories";

const bodySchema = z.object({
  weeklyOffDays: z.array(z.number().int().min(0).max(6)).max(6),
  confirmMarkedExclusion: z.boolean().default(false),
});

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const parsed = bodySchema.parse(await req.json());
    const db = getDb();
    const semester = await updateWeeklyOffDays(
      db,
      auth.userId,
      id,
      parsed.weeklyOffDays,
      parsed.confirmMarkedExclusion
    );
    return NextResponse.json({ semester });
  } catch (err) {
    return handleApiError(err);
  }
}
