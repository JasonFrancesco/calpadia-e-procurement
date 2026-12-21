import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://eproc:eproc_local_password@localhost:5432/calpadia_eproc"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  AUTH_SECRET: z
    .string()
    .min(16)
    .default("dev-only-calpadia-eproc-secret-change-in-prod"),
  UPLOAD_STORAGE_DIR: z.string().default("./storage/uploads"),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(5).default(5),
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().default(1025),
  SMTP_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  SMTP_FROM: z.string().default("E-Procurement Calpadia <no-reply@calpadia.local>"),
});

export const env = envSchema.parse(process.env);
export const MAX_UPLOAD_BYTES = env.MAX_UPLOAD_MB * 1024 * 1024;
