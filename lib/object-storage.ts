/**
 * Durable file storage backed by Supabase Storage.
 *
 * The app's PDF / OCR / DOCX pipelines work on local files under ./storage
 * (Python, Tesseract and Chromium all need real paths). On Replit that disk
 * was persistent; on Vercel each instance has its own short-lived disk. This
 * module keeps ./storage as a local cache and mirrors every file to a Supabase
 * Storage bucket under the same relative key (e.g. "pdfs/<uuid>.pdf"):
 *
 *   - persistStorageFile(absPath)     → call after writing a file under ./storage
 *   - ensureLocalStorageFile(absPath) → call before reading one; downloads it
 *                                       from the bucket if this instance lacks it
 *
 * When SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set (local dev), both
 * functions are no-ops and the app behaves exactly as before.
 */
import { existsSync } from "fs";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";

const STORAGE_ROOT = path.join(process.cwd(), "storage");
const BUCKET = process.env.SUPABASE_STORAGE_BUCKET || "contentech-files";

function config() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
}

export function isObjectStorageEnabled(): boolean {
  return config() !== null;
}

/** Map an absolute path under ./storage to its bucket key, or null. */
function keyFor(absPath: string): string | null {
  const rel = path.relative(STORAGE_ROOT, path.resolve(absPath));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join("/");
}

function contentTypeFor(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "pdf": return "application/pdf";
    case "png": return "image/png";
    case "jpg":
    case "jpeg": return "image/jpeg";
    case "webp": return "image/webp";
    case "docx": return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "pptx": return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    default: return "application/octet-stream";
  }
}

/** Upload a file that was just written under ./storage. Throws on failure so
 *  callers never record a path that other instances cannot read. */
export async function persistStorageFile(absPath: string | null | undefined): Promise<void> {
  const cfg = config();
  if (!cfg || !absPath) return;
  const key = keyFor(absPath);
  if (!key) return;
  const body = await readFile(absPath);
  const res = await fetch(`${cfg.url}/storage/v1/object/${BUCKET}/${encodeURI(key)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.key}`,
      apikey: cfg.key,
      "Content-Type": contentTypeFor(key),
      "x-upsert": "true",
    },
    body,
  });
  if (!res.ok) {
    throw new Error(`Supabase Storage upload failed for ${key}: ${res.status} ${await res.text().catch(() => "")}`);
  }
}

/** Make sure a ./storage file exists on this instance's disk, downloading it
 *  from the bucket if needed. Returns true when the file is available. */
export async function ensureLocalStorageFile(absPath: string | null | undefined): Promise<boolean> {
  if (!absPath) return false;
  if (existsSync(absPath)) return true;
  const cfg = config();
  if (!cfg) return false;
  const key = keyFor(absPath);
  if (!key) return false;
  const res = await fetch(`${cfg.url}/storage/v1/object/authenticated/${BUCKET}/${encodeURI(key)}`, {
    headers: { Authorization: `Bearer ${cfg.key}`, apikey: cfg.key },
  });
  if (!res.ok) return false;
  await mkdir(path.dirname(absPath), { recursive: true });
  await writeFile(absPath, Buffer.from(await res.arrayBuffer()));
  return true;
}
