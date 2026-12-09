import { ApiRequestError } from '../../../src/lib/api-request';
import { ROLE } from '../../../src/modules/constants';
import {
  awaitPendingWait, awaitSalesOrderResult, listWaits, resolveWait, signInAdmin, startSalesOrder, waitUntil,
} from '../../../src/services/order-api';
import { stubFetch } from '../../helpers/fetch-stub';

const URL_BASE = 'http://lt.test';
const FAST = { timeoutMs: 200, pollMs: 1 };
const REF = { salesOrderId: 'S-1', orderIds: ['A-1'] };
const PARENT_ROWS = 'GET /api/escalations/by-workflow/sales-order-S-1';
const ITEM_ROWS = 'GET /api/escalations/by-workflow/sales-order-S-1-A-1';
const RESULT = 'GET /api/workflows/sales-order-S-1/result';
const INVOKE = 'POST /api/workflows/salesOrderRequest/invoke';
const INPUT = { salesOrderId: 'S-1', items: [{ orderId: 'A-1', quantity: 2 }] };
const row = (role: string, status = 'pending') => ({ id: `e-${role}`, status, role });
const none = { body: { escalations: [] } };

afterEach(() => vi.unstubAllGlobals());

describe('order api', () => {
  it('signs the admin in and returns the token', async () => {
    const { calls } = stubFetch({ 'POST /api/auth/login': { body: { token: 'jwt' } } });
    expect(await signInAdmin(URL_BASE, { username: 'superadmin', password: 'pw' })).toBe('jwt');
    expect(calls[0].body).toEqual({ username: 'superadmin', password: 'pw' });
  });

  it('starts a sales order under the workflow id its sales order id names', async () => {
    const { calls } = stubFetch({ [INVOKE]: { body: {} } });
    expect(await startSalesOrder(URL_BASE, 'jwt', { ...INPUT, timeout: '3s' })).toBe('sales-order-S-1');
    expect(calls[0]).toMatchObject({ authorization: 'Bearer jwt', body: { workflowId: 'sales-order-S-1', data: { ...INPUT, timeout: '3s' } } });
  });

  it('surfaces a refused start as a typed error', async () => {
    stubFetch({ [INVOKE]: { status: 403, body: { error: 'forbidden' } } });
    const err = await startSalesOrder(URL_BASE, 'jwt', INPUT).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiRequestError);
    expect((err as ApiRequestError).status).toBe(403);
  });

  it('lists the rows the sales order and each item run have opened', async () => {
    stubFetch({
      [PARENT_ROWS]: [{ body: { escalations: [row(ROLE.MANUFACTURING)] } }, { body: {} }],
      [ITEM_ROWS]: [{ body: { escalations: [row(ROLE.PRESCRIPTION_REVIEWER, 'resolved')] } }, { body: {} }],
    });
    expect(await listWaits(URL_BASE, 'jwt', REF)).toEqual([row(ROLE.MANUFACTURING), row(ROLE.PRESCRIPTION_REVIEWER, 'resolved')]);
    expect(await listWaits(URL_BASE, 'jwt', REF)).toEqual([]);
  });

  it('waits for a pending row in the named role', async () => {
    const { calls } = stubFetch({
      [PARENT_ROWS]: [
        none,
        { body: { escalations: [row(ROLE.MANUFACTURING, 'resolved')] } },
        { body: { escalations: [row(ROLE.MANUFACTURING, 'resolved'), row(ROLE.SHIPPING)] } },
      ],
      [ITEM_ROWS]: none,
    });
    expect(await awaitPendingWait(URL_BASE, 'jwt', REF, FAST, ROLE.SHIPPING)).toEqual(row(ROLE.SHIPPING));
    expect(calls.filter((call) => call.url.endsWith('sales-order-S-1'))).toHaveLength(3);
  });

  it('takes any pending row when no role is named, from an item run too', async () => {
    stubFetch({ [PARENT_ROWS]: none, [ITEM_ROWS]: { body: { escalations: [row(ROLE.PRESCRIPTION_REVIEWER)] } } });
    expect((await awaitPendingWait(URL_BASE, 'jwt', REF, FAST)).role).toBe(ROLE.PRESCRIPTION_REVIEWER);
  });

  it('times out naming the sales order and the queue', async () => {
    stubFetch({ [PARENT_ROWS]: { body: { escalations: [row(ROLE.MANUFACTURING)] } }, [ITEM_ROWS]: none });
    await expect(awaitPendingWait(URL_BASE, 'jwt', REF, { timeoutMs: 5, pollMs: 1 }, ROLE.SHIPPING))
      .rejects.toThrow('timed out after 5ms waiting for sales order S-1 to reach the shipping queue');
  });

  it('closes a wait by its signal key as the caller', async () => {
    const { calls } = stubFetch({ 'POST /api/escalations/resolve-by-signal-key': { body: {} } });
    await resolveWait(URL_BASE, 'lt_bot_1', 'manufacturing-S-1', { completed: true });
    expect(calls[0]).toMatchObject({ authorization: 'Bearer lt_bot_1', body: { signalKey: 'manufacturing-S-1', resolverPayload: { completed: true } } });
  });

  it('surfaces a repeated resolve as a typed error', async () => {
    stubFetch({ 'POST /api/escalations/resolve-by-signal-key': { status: 409, body: { error: 'already resolved' } } });
    await expect(resolveWait(URL_BASE, 't', 'k', {})).rejects.toMatchObject({ status: 409 });
  });

  it('waits for the workflow to complete and returns its result', async () => {
    const done = { salesOrderId: 'S-1', status: 'shipped' };
    stubFetch({ [RESULT]: [{ body: { state: 'running' } }, { body: { state: 'completed', result: { data: done } } }] });
    expect(await awaitSalesOrderResult(URL_BASE, 'jwt', 'S-1', FAST)).toEqual(done);
  });
});

describe('waitUntil', () => {
  it('returns the first value that is read', async () => {
    const read = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(0);
    expect(await waitUntil('a value', FAST, read)).toBe(0);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('throws once the time is up', async () => {
    await expect(waitUntil('nothing', { timeoutMs: 3, pollMs: 1 }, async () => undefined)).rejects.toThrow('timed out after 3ms waiting for nothing');
  });
});
