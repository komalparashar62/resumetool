import path from "node:path";

/**
 * True on serverless hosting (Vercel) when no permanent data folder is configured.
 * There the app folder is read-only and only /tmp is writable, and /tmp is wiped whenever the server instance is replaced.
 */
export function storageIsTemporary(): boolean {
  return !!process.env.VERCEL && !process.env.CAREEROS_DATA_DIR && !process.env.DATABASE_PATH;
}

/** Root of private local data (database, files, secret key). Never served statically. */
export function dataDir(): string {
  if (process.env.CAREEROS_DATA_DIR) return path.resolve(process.env.CAREEROS_DATA_DIR);
  if (storageIsTemporary()) return "/tmp/careeros";
  return path.join(process.cwd(), "data");
}
export function filesDir(): string {
  return path.join(dataDir(), "files");
}
