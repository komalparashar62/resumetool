import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { authenticate, startSession } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { AppError } from "@/lib/errors";

const Body = z.object({ email: z.string(), password: z.string() });
const attempts = new Map<string, { n: number; until: number }>();

export async function POST(req: NextRequest) {
  try {
    const b = Body.parse(await req.json());
    const key = b.email.toLowerCase();
    const a = attempts.get(key);
    if (a && a.n >= 5 && a.until > Date.now()) throw new AppError("rate_limited", "Too many attempts. Wait a minute and try again.", 429);
    const user = authenticate(b.email, b.password);
    if (!user) {
      attempts.set(key, { n: (a?.n ?? 0) + 1, until: Date.now() + 60_000 });
      throw new AppError("invalid_credentials", "Email or password is incorrect", 401);
    }
    attempts.delete(key);
    await startSession(user.id);
    return NextResponse.json({ user });
  } catch (e) {
    return errorResponse(e);
  }
}
