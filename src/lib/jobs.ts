import { processDueReminders } from "./reminders";
import { processWaitlistTimers } from "./waitlist";
import { now as clock } from "./time";

/** Un «tic» de la cola: se llama cada minuto (cron de Vercel, worker o cron interno en desarrollo). */
export async function runTick(ref: Date = clock()) {
  const reminders = await processDueReminders(ref);
  const waitlist = await processWaitlistTimers(ref);
  return { at: ref.toISOString(), reminders, waitlist };
}
