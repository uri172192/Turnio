/** Worker para servidores propios (VPS, Railway, Fly…): ejecuta la cola cada 30 s. */
import "dotenv/config";
import { runTick } from "../src/lib/jobs";

const every = Number(process.env.WORKER_INTERVAL_SECONDS ?? 30) * 1000;
async function loop() {
  try {
    const r = await runTick();
    if (r.reminders.claimed || r.waitlist.expiredOffers || r.waitlist.released) console.log(JSON.stringify(r));
  } catch (e) {
    console.error("[worker]", e);
  }
  setTimeout(loop, every);
}
console.log(`Worker de Turnio en marcha (cada ${every / 1000} s)`);
loop();
