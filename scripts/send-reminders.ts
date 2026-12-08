import { getDb, getPgPool } from "../lib/db/client";
import {
  createVapidPushSender,
  processDueReminders,
} from "../lib/reminders/scheduler";

async function main() {
  const sender = createVapidPushSender();
  if (!sender) {
    console.error(
      "VAPID keys are not configured. Set NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY."
    );
    process.exit(1);
  }
  const db = getDb();
  try {
    const result = await processDueReminders(db, sender, new Date());
    console.log("Reminder tick complete:", JSON.stringify(result));
  } finally {
    await getPgPool().end();
  }
}

main().catch((err) => {
  console.error("Reminder tick failed:", err);
  process.exit(1);
});
