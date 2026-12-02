import { defineConfig } from "drizzle-kit";
import { requireEnv } from "./src/lib/env";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DIRECT_URL || requireEnv("DATABASE_URL"),
  },
});
