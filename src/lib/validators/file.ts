import { z } from "zod";

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // Maksimal 5 MB sesuai parameter sistem

export const ALLOWED_DOCUMENT_MIMES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "text/csv",
] as const;

export const documentFileSchema = z
  .file()
  .min(1, "File tidak boleh kosong.")
  .max(MAX_FILE_SIZE_BYTES, "Ukuran file melebihi batas maksimal 5 MB.")
  .mime([...ALLOWED_DOCUMENT_MIMES], "Format file harus PDF, DOCX, DOC, XLSX, CSV, JPG, atau PNG.");

export const spreadsheetFileSchema = z
  .file()
  .min(1, "File import tidak boleh kosong.")
  .max(MAX_FILE_SIZE_BYTES, "Ukuran file import maksimal 5 MB.")
  .mime(
    ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    "Format file import harus Excel (.xlsx).",
  );
