import path from "node:path";

/** Root of private local data (database, files, secret key). Never served statically. */
export function dataDir(): string {
  return process.env.CAREEROS_DATA_DIR ? path.resolve(process.env.CAREEROS_DATA_DIR) : path.join(process.cwd(), "data");
}
export function filesDir(): string {
  return path.join(dataDir(), "files");
}
