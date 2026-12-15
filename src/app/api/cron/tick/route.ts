import { NextResponse } from "next/server";
import { runTick } from "@/lib/jobs";

/**
 * Ejecuta la cola (recordatorios y lista de espera). Llamarlo cada minuto:
 * Vercel Cron (vercel.json), cron-job.org o el worker (`npm run worker`).
 * Protegido con CRON_SECRET (Vercel lo envía como «Authorization: Bearer …»).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  const q = new URL(req.url).searchParams.get("secret");
  if (secret ? auth !== `Bearer ${secret}` && q !== secret : process.env.NODE_ENV === "production") {
    return new Response("Unauthorized", { status: 401 });
  }
  return NextResponse.json(await runTick());
}
export const POST = GET;
