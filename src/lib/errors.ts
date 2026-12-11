/** Consistent application error. `code` is stable and machine-readable. */
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message);
  }
}
export const notFound = (what = "Resource") => new AppError("not_found", `${what} not found`, 404);
export const forbidden = () => new AppError("forbidden", "You do not have access to this resource", 403);
export const unauthorized = () => new AppError("unauthorized", "Sign in required", 401);
export const badRequest = (message: string, details?: unknown) => new AppError("bad_request", message, 400, details);
export const conflict = (message: string, details?: unknown) => new AppError("conflict", message, 409, details);
/** An optional external provider (AI, search, email, Google) is not configured. */
export const notConfigured = (provider: string, message?: string) =>
  new AppError("provider_not_configured", message ?? `${provider} is not configured. Set it up in Settings → Providers, or use the manual option.`, 424, { provider });
export const providerUnavailable = (provider: string, message: string) => new AppError("provider_unavailable", message, 502, { provider });
