import { BOT, CARRIER_STATUS, ORDER_STATUS, ROLE, ROLE_TYPE, pickupKey, manufacturingKey } from '../modules/constants';
import type { ManufacturingOutcome, SalesOrderResult } from '../types/order';
import { issueBotKey, type AdminLogin, type BotSpec } from './bot-key';
import { awaitPendingWait, awaitSalesOrderResult, resolveWait, signInAdmin, startSalesOrder } from './order-api';

export interface SmokeOptions {
  salesOrderId?: string;
  /** How long each wait (a pending row, the result) may take. */
  timeoutMs?: number;
  pollMs?: number;
}

const SMOKE_WAIT = '10m';
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_POLL_MS = 1000;

/** What the smoke bot reports for manufacturing, as a site would. */
export const SMOKE_OUTCOME: ManufacturingOutcome = { completed: true, site: 'smoke', units: ['SMOKE-1'] };

/** A bot that stands in for a site and for the carrier scan. */
export const SMOKE_BOT: BotSpec = {
  name: BOT.SMOKE,
  description: 'Reports manufacturing and the pickup scan for the sales order a smoke run starts',
  roles: [
    { role: ROLE.MANUFACTURING, type: ROLE_TYPE.MEMBER },
    { role: ROLE.SHIPPING, type: ROLE_TYPE.MEMBER },
  ],
};

/**
 * Run one sales order of one item from start to shipped: start it, report
 * manufacturing as a site would, scan the pickup, and return the workflow's
 * result. Throws unless the sales order ends as shipped.
 */
export async function runHandoffSmoke(url: string, admin: AdminLogin, options: SmokeOptions = {}): Promise<SalesOrderResult> {
  const salesOrderId = options.salesOrderId ?? `SMOKE-${Date.now().toString(36)}`;
  const polling = { timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS, pollMs: options.pollMs ?? DEFAULT_POLL_MS };

  // 1. Sign in and mint the bot's key
  const token = await signInAdmin(url, admin);
  const bot = await issueBotKey(url, admin, SMOKE_BOT, { attempts: 1 });

  // 2. Start the sales order
  const ref = { salesOrderId, orderIds: [`${salesOrderId}-A`] };
  await startSalesOrder(url, token, { salesOrderId, items: [{ orderId: ref.orderIds[0], quantity: 1 }], timeout: SMOKE_WAIT });

  // 3. Report manufacturing once the sales order reaches the manufacturing queue
  await awaitPendingWait(url, token, ref, polling, ROLE.MANUFACTURING);
  await resolveWait(url, bot.apiKey, manufacturingKey(salesOrderId), { ...SMOKE_OUTCOME, salesOrderId });

  // 4. Scan the pickup once the carrier is booked
  await awaitPendingWait(url, token, ref, polling, ROLE.SHIPPING);
  await resolveWait(url, bot.apiKey, pickupKey(salesOrderId), {
    carrierStatus: CARRIER_STATUS.PICKED_UP,
    scannedAt: new Date().toISOString(),
  });

  // 5. Read the workflow's result
  const result = await awaitSalesOrderResult(url, token, salesOrderId, polling);
  if (result.status !== ORDER_STATUS.SHIPPED) {
    throw new Error(`sales order ${salesOrderId} ended as ${result.status}, expected ${ORDER_STATUS.SHIPPED}`);
  }
  return result;
}
