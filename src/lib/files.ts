import "server-only";
import fs from "node:fs";
import path from "node:path";
import { filesDir } from "./paths";
import { newId, sha256 } from "./util";
import { badRequest } from "./errors";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const ALLOWED_TYPES: Record<string, { mimes: string[]; magic?: (b: Buffer) => boolean }> = {
  ".pdf": { mimes: ["application/pdf"], magic: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  ".docx": {
    mimes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream", "application/zip"],
    magic: (b) => b[0] === 0x50 && b[1] === 0x4b,
  },
  ".txt": { mimes: ["text/plain", "application/octet-stream", ""] },
  ".md": { mimes: ["text/markdown", "text/plain", "application/octet-stream", ""] },
  ".png": { mimes: ["image/png"], magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  ".jpg": { mimes: ["image/jpeg"], magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  ".jpeg": { mimes: ["image/jpeg"], magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
};

/** Validate size, extension, declared MIME type and magic bytes. Returns the normalised extension. */
export function validateUpload(filename: string, mime: string, buf: Buffer, allowedExts = Object.keys(ALLOWED_TYPES)): string {
  if (buf.length === 0) throw badRequest("The file is empty");
  if (buf.length > MAX_UPLOAD_BYTES) throw badRequest(`File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB)`);
  const ext = path.extname(filename).toLowerCase();
  if (!allowedExts.includes(ext) || !ALLOWED_TYPES[ext]) throw badRequest(`Unsupported file type ${ext || "(none)"}. Allowed: ${allowedExts.join(", ")}`);
  const spec = ALLOWED_TYPES[ext];
  if (mime && !spec.mimes.includes(mime)) throw badRequest(`File content type ${mime} does not match ${ext}`);
  if (spec.magic && !spec.magic(buf)) throw badRequest(`File content does not look like a valid ${ext} file`);
  if ((ext === ".txt" || ext === ".md") && buf.includes(0)) throw badRequest("Text file contains binary data");
  return ext;
}

export function safeFilename(name: string): string {
  return path.basename(name).replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
}

/** Store bytes privately under data/files/<userId>/; returns the relative path and hash. */
export function saveUserFile(userId: string, buf: Buffer, ext: string): { relPath: string; sha256: string; size: number } {
  const dir = path.join(filesDir(), userId);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = `${newId()}${ext}`;
  fs.writeFileSync(path.join(dir, name), buf, { mode: 0o600 });
  return { relPath: path.join(userId, name), sha256: sha256(buf), size: buf.length };
}

function resolveSafe(relPath: string): string {
  const root = path.resolve(filesDir());
  const abs = path.resolve(root, relPath);
  if (!abs.startsWith(root + path.sep)) throw badRequest("Invalid file path");
  return abs;
}

export function readUserFile(relPath: string): Buffer {
  return fs.readFileSync(resolveSafe(relPath));
}

export function deleteUserFile(relPath: string) {
  try {
    fs.unlinkSync(resolveSafe(relPath));
  } catch {}
}

export function deleteAllUserFiles(userId: string) {
  fs.rmSync(path.join(filesDir(), userId), { recursive: true, force: true });
}

/** Build a download response for private file bytes. Caller MUST check ownership first. */
export function fileResponse(buf: Buffer, filename: string, mime: string): Response {
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename="${safeFilename(filename)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ics": "text/calendar; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
};
