import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env, MAX_UPLOAD_BYTES } from "@/config/env";
import {
  ensurePersistenceTables,
  getPgPool,
  isPostgresPersistenceEnabled,
} from "@/lib/pg-client";
import { ALLOWED_DOCUMENT_MIMES } from "@/lib/validators/file";

export interface StoredFileMeta {
  id: string;
  originalName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
}

const STORAGE_ROOT = path.resolve(process.cwd(), env.UPLOAD_STORAGE_DIR);

// Validasi magic bytes sederhana untuk keamanan upload (mencegah rename .exe -> .pdf)
function verifyMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 4) return false;
  if (mimeType === "application/pdf") {
    return buf.subarray(0, 4).toString("ascii") === "%PDF";
  }
  if (mimeType === "image/png") {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  if (mimeType === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (
    mimeType ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return buf[0] === 0x50 && buf[1] === 0x4b; // ZIP/OOXML (XLSX / DOCX) signature
  }
  if (mimeType === "application/msword") {
    return (
      buf[0] === 0xd0 &&
      buf[1] === 0xcf &&
      buf[2] === 0x11 &&
      buf[3] === 0xe0
    ); // OLE2 (.doc) signature
  }
  if (mimeType === "text/csv" || mimeType === "application/vnd.ms-excel") {
    return !buf.includes(0x00); // Text CSV tidak mengandung null byte biner
  }
  return false;
}

export function getExtensionFromMime(mimeType: string): string {
  switch (mimeType) {
    case "application/pdf":
      return ".pdf";
    case "image/jpeg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return ".xlsx";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return ".docx";
    case "application/msword":
      return ".doc";
    case "text/csv":
      return ".csv";
    default:
      return ".bin";
  }
}

export async function saveUploadedFile(
  file: File,
  maxBytes = MAX_UPLOAD_BYTES,
): Promise<StoredFileMeta> {
  if (file.size <= 0) {
    throw new Error("File tidak boleh kosong.");
  }
  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`Ukuran file ${file.name} melebihi batas maksimal ${maxMb} MB.`);
  }
  if (
    !(ALLOWED_DOCUMENT_MIMES as readonly string[]).includes(file.type)
  ) {
    throw new Error(
      `Format file ${file.name} tidak diizinkan. Gunakan PDF, DOCX, DOC, XLSX, CSV, JPG, atau PNG.`,
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (!verifyMagicBytes(buffer, file.type)) {
    throw new Error(
      `Isi file ${file.name} tidak sesuai dengan ekstensi/format yang dinyatakan.`,
    );
  }

  const id = crypto.randomUUID();
  const ext = getExtensionFromMime(file.type);
  const storedFileName = `${id}${ext}`;

  if (isPostgresPersistenceEnabled()) {
    await ensurePersistenceTables();
    const pool = getPgPool();
    await pool.query(
      `INSERT INTO eproc_stored_files (stored_file_name, original_name, mime_type, size_bytes, content)
       VALUES ($1, $2, $3, $4, $5)`,
      [storedFileName, file.name, file.type, buffer.length, buffer],
    );
  } else {
    await fs.mkdir(STORAGE_ROOT, { recursive: true });
    const fullPath = path.join(STORAGE_ROOT, storedFileName);
    await fs.writeFile(fullPath, buffer);
  }

  return {
    id,
    originalName: file.name,
    storedFileName,
    mimeType: file.type,
    sizeBytes: buffer.length,
    uploadedAt: new Date().toISOString(),
  };
}

export async function readStoredFile(storedFileName: string): Promise<Buffer> {
  const safeName = path.basename(storedFileName);
  if (isPostgresPersistenceEnabled()) {
    await ensurePersistenceTables();
    const pool = getPgPool();
    const res = await pool.query<{ content: Buffer }>(
      `SELECT content FROM eproc_stored_files WHERE stored_file_name = $1 LIMIT 1`,
      [safeName],
    );
    if (res.rows.length === 0) {
      throw new Error("File tidak ditemukan di database storage.");
    }
    return res.rows[0].content;
  }
  const fullPath = path.join(STORAGE_ROOT, safeName);
  return fs.readFile(fullPath);
}
