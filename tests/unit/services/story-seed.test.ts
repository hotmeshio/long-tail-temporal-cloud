import { BOT, ROLE } from '../../../src/modules/constants';
import { STORY_SALES_ORDERS } from '../../../src/modules/order-fixtures';
import { SMOKE_OUTCOME } from '../../../src/services/handoff-smoke';
import { seedStory } from '../../../src/services/story-seed';
import { stubFetch, type StubbedCall } from '../../helpers/fetch-stub';

const URL_BASE = 'http://lt.test';
const ADMIN = { username: 'superadmin', password: 'pw' };
const FAST = { timeoutMs: 200, pollMs: 1 };
const SALES_ORDER_IDS = STORY_SALES_ORDERS.map((order) => order.salesOrderId);
/** Where each story sales order waits: an item's review, an item's lens blank. */
const PARKS_IN: Record<string, string> = { 'S-1001': ROLE.PRESCRIPTION_REVIEWER, 'S-1002': ROLE.ORDER_CLERK };
const pending = (role: string) => ({ id: `e-${role}`, status: 'pending', role });
const none = { body: { escalations: [] } };
const salesOrderOf = (call: StubbedCall) => call.url.split('/sales-order-')[1].match(/^S-\d+/)![0];

/**
 * A stack where a sales order has rows only once it is started. The parent run
 * holds the manufacturing and shipping rows; the first item run holds a review
 * or a lens blank row.
 */
function stack(existing: string[] = [], parksIn: Record<string, string> = PARKS_IN) {
  const there = new Set(existing);
  const reported = new Set<string>();
  const parentRoute = (call: StubbedCall) => {
    const id = salesOrderOf(call);
    if (!there.has(id)) return none;
    if (reported.has(id)) return { body: { escalations: [{ ...pending(ROLE.MANUFACTURING), status: 'resolved' }, pending(ROLE.SHIPPING)] } };
    return parksIn[id] === ROLE.MANUFACTURING ? { body: { escalations: [pending(ROLE.MANUFACTURING)] } } : none;
  };
  const itemRoute = (call: StubbedCall) => {
    const id = salesOrderOf(call);
    return there.has(id) && parksIn[id] !== ROLE.MANUFACTURING ? { body: { escalations: [pending(parksIn[id])] } } : none;
  };
  return stubFetch({
    'POST /api/auth/login': { body: { token: 'jwt' } },
    'POST /api/workflows/salesOrderRequest/invoke': (call) => {
      there.add((call.body as { data: { salesOrderId: string } }).data.salesOrderId);
      return { body: {} };
    },
    ...Object.fromEntries(STORY_SALES_ORDERS.flatMap(({ salesOrderId, items }) => [
      [`GET /api/escalations/by-workflow/sales-order-${salesOrderId}`, parentRoute],
      ...items.map((item, i) => [`GET /api/escalations/by-workflow/sales-order-${salesOrderId}-${item.orderId}`, i === 0 ? itemRoute : () => none]),
    ])),
    'GET /api/bot-accounts': { body: [{ id: 'bot-1', external_id: BOT.SMOKE }] },
    'POST /api/bot-accounts/bot-1/roles': { status: 201, body: {} },
    'POST /api/bot-accounts/bot-1/api-keys': { body: { id: 'k1', rawKey: 'lt_bot_smoke' } },
    'GET /api/bot-accounts/bot-1/api-keys': { body: [{ id: 'k1' }] },
    'POST /api/escalations/resolve-by-signal-key': (call) => {
      reported.add((call.body as { signalKey: string }).signalKey.replace('manufacturing-', ''));
      return { body: {} };
    },
  });
}
const invokes = (calls: StubbedCall[]) => calls.filter((c) => c.url.endsWith('/invoke'));

afterEach(() => vi.unstubAllGlobals());

describe('seedStory', () => {
  it('starts the story sales orders and reports where each waits', async () => {
    const { calls } = stack();
    expect(await seedStory(URL_BASE, ADMIN, FAST))
      .toEqual(SALES_ORDER_IDS.map((salesOrderId) => ({ salesOrderId, started: true, waitingIn: PARKS_IN[salesOrderId] })));
    expect(invokes(calls).map((c) => c.body)).toEqual(STORY_SALES_ORDERS.map(({ salesOrderId, items }) => ({
      workflowId: `sales-order-${salesOrderId}`, data: { salesOrderId, items },
    })));
  });

  it('starts nothing on a second run', async () => {
    const { calls } = stack([...SALES_ORDER_IDS]);
    const story = await seedStory(URL_BASE, ADMIN, FAST);
    expect(invokes(calls)).toHaveLength(0);
    expect(story.every((order) => !order.started)).toBe(true);
  });

  it('starts only the sales orders that are not there yet', async () => {
    const { calls } = stack(['S-1001']);
    const story = await seedStory(URL_BASE, ADMIN, FAST);
    expect(invokes(calls)).toHaveLength(1);
    expect(story.filter((order) => order.started).map((order) => order.salesOrderId)).toEqual(['S-1002']);
  });

  it('reports manufacturing for a named sales order, which then waits for the carrier', async () => {
    const { calls } = stack([], { ...PARKS_IN, 'S-1002': ROLE.MANUFACTURING });
    const story = await seedStory(URL_BASE, ADMIN, { ...FAST, reportManufacturing: ['S-1002'] });
    expect(story.find((order) => order.salesOrderId === 'S-1002')?.waitingIn).toBe(ROLE.SHIPPING);
    expect(story.find((order) => order.salesOrderId === 'S-1001')?.waitingIn).toBe(ROLE.PRESCRIPTION_REVIEWER);
    const resolve = calls.find((c) => c.url.endsWith('/resolve-by-signal-key'));
    expect(resolve).toMatchObject({
      authorization: 'Bearer lt_bot_smoke',
      body: { signalKey: 'manufacturing-S-1002', resolverPayload: { ...SMOKE_OUTCOME, salesOrderId: 'S-1002' } },
    });
  });

  it('leaves a named sales order alone when it waits somewhere other than manufacturing', async () => {
    const { calls } = stack();
    await seedStory(URL_BASE, ADMIN, { ...FAST, reportManufacturing: ['S-1001'] });
    expect(calls.some((c) => c.url.endsWith('/resolve-by-signal-key'))).toBe(false);
  });

  it('times out when a sales order never parks', async () => {
    stubFetch({
      'POST /api/auth/login': { body: { token: 'jwt' } },
      'POST /api/workflows/salesOrderRequest/invoke': { body: {} },
      ...Object.fromEntries(STORY_SALES_ORDERS.flatMap(({ salesOrderId, items }) => [
        [`GET /api/escalations/by-workflow/sales-order-${salesOrderId}`, none],
        ...items.map((item) => [`GET /api/escalations/by-workflow/sales-order-${salesOrderId}-${item.orderId}`, none]),
      ])),
    });
    await expect(seedStory(URL_BASE, ADMIN, { timeoutMs: 5, pollMs: 1 })).rejects.toThrow('waiting for sales order S-1001 to reach a queue');
  });

  it('fails when the admin cannot sign in', async () => {
    stubFetch({ 'POST /api/auth/login': { status: 401, body: { error: 'bad credentials' } } });
    await expect(seedStory(URL_BASE, ADMIN, FAST)).rejects.toMatchObject({ status: 401 });
  });
});
