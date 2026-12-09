import { requestApi } from '../lib/api-request';
import { WORKFLOW, itemWorkflowId, workflowIdFor, type Role } from '../modules/constants';
import type { SalesOrderInput, SalesOrderResult } from '../types/order';
import type { AdminLogin } from './bot-key';

export interface WaitRow { id: string; status: string; role: string }
export interface Polling { timeoutMs: number; pollMs: number }

const STATUS_PENDING = 'pending';
const STATE_COMPLETED = 'completed';

interface WorkflowRead { state?: string; result?: { data: SalesOrderResult } | null }

export async function signInAdmin(url: string, admin: AdminLogin): Promise<string> {
  const { token } = await requestApi<{ token: string }>(url, { method: 'POST', path: '/api/auth/login', body: admin });
  return token;
}

/** Start a sales order under the workflow id its sales order id names. */
export async function startSalesOrder(url: string, token: string, input: SalesOrderInput): Promise<string> {
  const workflowId = workflowIdFor(input.salesOrderId);
  await requestApi(url, {
    method: 'POST',
    path: `/api/workflows/${WORKFLOW.SALES_ORDER_REQUEST}/invoke`,
    token,
    body: { workflowId, data: input },
  });
  return workflowId;
}

/** A sales order and the orders its items run under, so every row it opens can be listed. */
export interface SalesOrderRef { salesOrderId: string; orderIds: string[] }

async function rowsOfRun(url: string, token: string, workflowId: string): Promise<WaitRow[]> {
  const listed = await requestApi<{ escalations?: WaitRow[] }>(url, { method: 'GET', path: `/api/escalations/by-workflow/${workflowId}`, token });
  return listed?.escalations ?? [];
}

/** Every row the sales order and its item runs have opened, in any status. */
export async function listWaits(url: string, token: string, ref: SalesOrderRef): Promise<WaitRow[]> {
  const parent = workflowIdFor(ref.salesOrderId);
  const runs = [parent, ...ref.orderIds.map((orderId) => itemWorkflowId(parent, orderId))];
  return (await Promise.all(runs.map((run) => rowsOfRun(url, token, run)))).flat();
}

/** Wait for the sales order to park on a pending row, in one role when a role is named. */
export async function awaitPendingWait(url: string, token: string, ref: SalesOrderRef, polling: Polling, role?: Role): Promise<WaitRow> {
  const where = role ? `the ${role} queue` : 'a queue';
  return waitUntil(`sales order ${ref.salesOrderId} to reach ${where}`, polling, async () => {
    const rows = await listWaits(url, token, ref);
    return rows.find((row) => row.status === STATUS_PENDING && (!role || row.role === role));
  });
}

/** Close a wait by its signal key, as the caller the token names. */
export async function resolveWait(url: string, token: string, signalKey: string, resolverPayload: Record<string, unknown>): Promise<void> {
  await requestApi(url, {
    method: 'POST',
    path: '/api/escalations/resolve-by-signal-key',
    token,
    body: { signalKey, resolverPayload },
  });
}

export async function awaitSalesOrderResult(url: string, token: string, salesOrderId: string, polling: Polling): Promise<SalesOrderResult> {
  const workflowId = workflowIdFor(salesOrderId);
  return waitUntil(`workflow ${workflowId} to complete`, polling, async () => {
    const read = await requestApi<WorkflowRead>(url, { method: 'GET', path: `/api/workflows/${workflowId}/result`, token });
    return read?.state === STATE_COMPLETED ? read.result?.data : undefined;
  });
}

export async function waitUntil<T>(what: string, polling: Polling, read: () => Promise<T | undefined>): Promise<T> {
  const started = performance.now();
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (performance.now() - started > polling.timeoutMs) {
      throw new Error(`timed out after ${polling.timeoutMs}ms waiting for ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, polling.pollMs));
  }
}
