import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const g = globalThis as unknown as { __turnioSql?: ReturnType<typeof postgres> };

export const sql =
  g.__turnioSql ??
  postgres(process.env.DATABASE_URL ?? "postgres://postgres@localhost:5432/turnio", {
    max: Number(process.env.DB_POOL_MAX ?? 5),
    prepare: false, // compatible con el pooler de Supabase (modo transacción)
  });
if (process.env.NODE_ENV !== "production") g.__turnioSql = sql;

export const db = drizzle(sql, { schema });
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DbOrTx = typeof db | Tx;
export { schema };
