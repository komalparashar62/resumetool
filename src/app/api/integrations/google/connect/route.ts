import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { startGoogleOAuth } from "@/lib/services/integrations/google";
import { OAUTH_STATE_COOKIE, OAUTH_STATE_MAX_AGE_S } from "@/lib/integrations/google";

/** Start the OAuth consent flow: store a CSRF state in an httpOnly cookie and redirect to Google. */
export const GET = route(async ({ user, req }) => {
  try {
    const { url, state } = startGoogleOAuth(user.id);
    const res = NextResponse.redirect(url);
    res.cookies.set(OAUTH_STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: "/api/integrations/google", maxAge: OAUTH_STATE_MAX_AGE_S });
    return res;
  } catch (e) {
    const msg = e instanceof AppError ? e.message : "Could not start Google sign-in.";
    return NextResponse.redirect(new URL(`/settings?tab=integrations&google_error=${encodeURIComponent(msg)}`, req.url));
  }
});
