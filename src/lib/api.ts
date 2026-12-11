import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z, ZodError, type ZodType } from "zod";
import { AppError } from "./errors";
import { requireApiUser, type SessionUser } from "./auth";

export interface ApiContext<P = Record<string, string>> {
  user: SessionUser;
  params: P;
  req: NextRequest;
}

/** Consistent JSON error body: { error: { code, message, details? } } */
export function errorResponse(err: unknown) {
  if (err instanceof AppError) {
    return NextResponse.json({ error: { code: err.code, message: err.message, details: err.details ?? null } }, { status: err.status });
  }
  if (err instanceof ZodError) {
    return NextResponse.json({ error: { code: "validation_error", message: "Invalid input", details: err.issues } }, { status: 400 });
  }
  console.error("[careeros] unhandled error:", err instanceof Error ? err.message : err);
  return NextResponse.json({ error: { code: "internal_error", message: "Something went wrong. Your saved work is unchanged." } }, { status: 500 });
}

type RouteCtx = { params: Promise<Record<string, string>> };

/**
 * Wrap an authenticated route handler: resolves the user, params, catches errors.
 * Handlers return plain data (serialised to JSON) or a Response.
 */
export function route<P = Record<string, string>>(handler: (ctx: ApiContext<P>) => Promise<unknown>) {
  return async (req: NextRequest, rc: RouteCtx) => {
    try {
      const user = await requireApiUser();
      const params = ((await rc?.params) ?? {}) as P;
      const result = await handler({ user, params, req });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** Parse and validate a JSON request body with a Zod schema. */
export async function body<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new AppError("bad_request", "Request body must be valid JSON", 400);
  }
  return schema.parse(raw);
}

export function query(req: NextRequest): URLSearchParams {
  return req.nextUrl.searchParams;
}

export { z };
