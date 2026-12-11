import { NextResponse } from "next/server";
import { route, query } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { completeGoogleOAuth } from "@/lib/services/integrations/google";
import { OAUTH_STATE_COOKIE, verifyOAuthState } from "@/lib/integrations/google";

/** OAuth redirect target: verify CSRF state against the httpOnly cookie, exchange the code, store tokens encrypted. */
export const GET = route(async ({ user, req }) => {
  const q = query(req);
  const back = (params: string) => {
    const res = NextResponse.redirect(new URL(`/settings?tab=integrations&${params}`, req.url));
    res.cookies.set(OAUTH_STATE_COOKIE, "", { httpOnly: true, path: "/api/integrations/google", maxAge: 0 });
    return res;
  };
  if (q.get("error")) return back(`google_error=${encodeURIComponent(`Google consent was not granted (${q.get("error")}).`)}`);
  if (!verifyOAuthState(q.get("state"), req.cookies.get(OAUTH_STATE_COOKIE)?.value)) return back(`google_error=${encodeURIComponent("Security check failed (state mismatch or expired). Start the connection again.")}`);
  const code = q.get("code");
  if (!code) return back(`google_error=${encodeURIComponent("Google did not return an authorization code.")}`);
  try {
    await completeGoogleOAuth(user.id, code);
    return back("google=connected");
  } catch (e) {
    return back(`google_error=${encodeURIComponent(e instanceof AppError ? e.message : "Token exchange failed.")}`);
  }
});
