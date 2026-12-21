import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/db/schema/index.ts",
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgresql://eproc:eproc_local_password@localhost:5432/calpadia_eproc",
  },
  verbose: true,
  strict: true,
});
