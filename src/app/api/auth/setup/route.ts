import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createUser, startSession, userCount } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { AppError } from "@/lib/errors";

const Body = z.object({ email: z.string().email(), displayName: z.string().max(120), password: z.string().min(10).max(200) });

/** First-run account creation. Disabled once an account exists (single private account). */
export async function POST(req: NextRequest) {
  try {
    if (userCount() > 0 && process.env.CAREEROS_ALLOW_SIGNUP !== "1") throw new AppError("forbidden", "Setup is already complete. Sign in instead.", 403);
    const b = Body.parse(await req.json());
    const user = createUser(b);
    await startSession(user.id);
    return NextResponse.json({ user });
  } catch (e) {
    return errorResponse(e);
  }
}
