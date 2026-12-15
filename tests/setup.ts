import { execSync } from "node:child_process";
process.env.DATABASE_URL = "postgres://postgres@localhost:5432/turnio_test";
process.env.WHATSAPP_MODE = "simulated";
execSync("npx tsx scripts/migrate.ts", { env: process.env, stdio: "ignore" });
