/**
 * En desarrollo (o con INTERNAL_CRON=true) la cola se ejecuta dentro del propio
 * servidor cada 30 s, para no tener que montar un cron aparte.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const enabled = process.env.INTERNAL_CRON ? process.env.INTERNAL_CRON === "true" : process.env.NODE_ENV !== "production";
  if (!enabled) return;
  const g = globalThis as unknown as { __turnioCron?: NodeJS.Timeout };
  if (g.__turnioCron) return;
  const { runTick } = await import("./lib/jobs");
  g.__turnioCron = setInterval(() => {
    runTick().catch((e) => console.error("[cron interno]", e));
  }, 30_000);
  console.log("Cola interna activada (cada 30 s)");
}
