// Start the story's sales orders against a running cloud and print the queue
// each waits in. Sales orders that are already there are left as they are.
//
//   LT_URL=https://cloud.example.com LT_ADMIN_USER=superadmin LT_ADMIN_PASSWORD=... npm run seed:story
//
// With --report-manufacturing a bot reports manufacturing for the last sales order, so it
// waits for the carrier without a site running.
try { require('dotenv/config'); } catch { /* env comes from the shell */ }

import { envRequired, envStr } from '../src/modules/config';
import { STORY_SALES_ORDERS } from '../src/modules/order-fixtures';
import { seedStory } from '../src/services/story-seed';

const REPORT_PRODUCTION_FLAG = '--report-manufacturing';

async function main(): Promise<void> {
  const url = envStr(process.env, 'LT_URL', `http://localhost:${envStr(process.env, 'APP_PORT', '3600')}`).replace(/\/+$/, '');
  const lastOrder = STORY_SALES_ORDERS[STORY_SALES_ORDERS.length - 1].salesOrderId;
  const story = await seedStory(
    url,
    { username: envStr(process.env, 'LT_ADMIN_USER', 'superadmin'), password: envRequired(process.env, 'LT_ADMIN_PASSWORD') },
    { reportManufacturing: process.argv.includes(REPORT_PRODUCTION_FLAG) ? [lastOrder] : [] },
  );
  for (const order of story) {
    console.log(`sales order ${order.salesOrderId}: ${order.started ? 'started' : 'already there'}, waiting in ${order.waitingIn}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
