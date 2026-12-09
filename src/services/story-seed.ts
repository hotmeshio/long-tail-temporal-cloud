import { ROLE, manufacturingKey } from '../modules/constants';
import { STORY_SALES_ORDERS } from '../modules/order-fixtures';
import { issueBotKey, type AdminLogin } from './bot-key';
import { SMOKE_BOT, SMOKE_OUTCOME } from './handoff-smoke';
import { awaitPendingWait, listWaits, resolveWait, signInAdmin, startSalesOrder, type SalesOrderRef } from './order-api';

export interface StoryOptions {
  /** Sales orders whose manufacturing a bot reports, so they wait for the carrier without a site running. */
  reportManufacturing?: string[];
  timeoutMs?: number;
  pollMs?: number;
}

export interface StoryOrder {
  salesOrderId: string;
  /** False when the sales order was already there. */
  started: boolean;
  /** The queue the sales order or one of its items is waiting in. */
  waitingIn: string;
}

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_POLL_MS = 1000;

/** A story sales order with the orders its items run under. */
function refOf(salesOrderId: string): SalesOrderRef {
  const found = STORY_SALES_ORDERS.find((order) => order.salesOrderId === salesOrderId);
  return { salesOrderId, orderIds: found ? found.items.map((item) => item.orderId) : [] };
}

/**
 * Start the story's sales orders and wait for each to park in a queue. A sales
 * order that already has rows is left as it is, so a second run starts nothing.
 */
export async function seedStory(url: string, admin: AdminLogin, options: StoryOptions = {}): Promise<StoryOrder[]> {
  const polling = { timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS, pollMs: options.pollMs ?? DEFAULT_POLL_MS };
  const reportManufacturing = options.reportManufacturing ?? [];
  const token = await signInAdmin(url, admin);

  // 1. Start the sales orders that are not there yet
  const started = new Set<string>();
  for (const { salesOrderId, items } of STORY_SALES_ORDERS) {
    if ((await listWaits(url, token, refOf(salesOrderId))).length > 0) continue;
    await startSalesOrder(url, token, { salesOrderId, items: items.map((item) => ({ ...item })) });
    started.add(salesOrderId);
  }

  // 2. Wait for each to park
  for (const { salesOrderId } of STORY_SALES_ORDERS) await awaitPendingWait(url, token, refOf(salesOrderId), polling);

  // 3. Report manufacturing for the named sales orders that still wait for a site
  for (const salesOrderId of reportManufacturing) {
    const row = await awaitPendingWait(url, token, refOf(salesOrderId), polling);
    if (row.role !== ROLE.MANUFACTURING) continue;
    const bot = await issueBotKey(url, admin, SMOKE_BOT, { attempts: 1 });
    await resolveWait(url, bot.apiKey, manufacturingKey(salesOrderId), { ...SMOKE_OUTCOME, salesOrderId });
    await awaitPendingWait(url, token, refOf(salesOrderId), polling, ROLE.SHIPPING);
  }

  // 4. Report where each sales order waits
  const story: StoryOrder[] = [];
  for (const { salesOrderId } of STORY_SALES_ORDERS) {
    const row = await awaitPendingWait(url, token, refOf(salesOrderId), polling);
    story.push({ salesOrderId, started: started.has(salesOrderId), waitingIn: row.role });
  }
  return story;
}
