import "dotenv/config";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL ?? "postgres://postgres@localhost:5432/turnio";
const sql = postgres(url, { max: 1, onnotice: () => {} });
const dir = join(process.cwd(), "migrations");

async function main() {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const done = new Set((await sql`SELECT name FROM schema_migrations`).map((r) => r.name as string));
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    const body = readFileSync(join(dir, f), "utf8").replace(/CREATE TABLE schema_migrations[^;]*;/, "");
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`INSERT INTO schema_migrations (name) VALUES (${f})`;
    });
    console.log("Aplicada", f);
  }
  console.log("Base de datos al día.");
  await sql.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
