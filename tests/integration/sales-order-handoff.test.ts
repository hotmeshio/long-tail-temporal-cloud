import { ASSET, CARRIER_STATUS, ORDER_DEFAULTS, ORDER_STATUS, PROFILE_DEFAULTS, ROLE, fileAlias, manufacturingKey, pickupKey } from '../../src/modules/constants';
import {
  pendingRow, signInAdmin, signInSite, startSalesOrder, storyItems, uniqueSalesOrderId, waitFor, workflowResult, type Caller,
} from '../helpers/compose-stack';

const RESOLVE = '/api/escalations/resolve-by-signal-key';
const parsed = (value: unknown) => (typeof value === 'string' ? JSON.parse(value) : value);
const outcomeFor = (salesOrderId: string) => ({
  completed: true, site: 'site-1', salesOrderId, bagKey: salesOrderId,
  units: [`${salesOrderId}-A-1`, `${salesOrderId}-A-2`, `${salesOrderId}-B-1`],
});

describe('sales order handoff', () => {
  let admin: Caller;
  let site: Caller;
  let botId: string;

  beforeAll(async () => {
    admin = await signInAdmin();
    ({ api: site, botId } = await signInSite());
  });

  const reportManufacturing = (salesOrderId: string, resolverPayload: Record<string, unknown> = outcomeFor(salesOrderId)) =>
    site('POST', RESOLVE, { signalKey: manufacturingKey(salesOrderId), resolverPayload });

  async function claimSalesOrder(salesOrderId: string) {
    const { status, data } = await site('POST', '/api/escalations/claim-by-facets', {
      query: { role: ROLE.MANUFACTURING, facets: { salesOrderId } }, limit: 1, durationMinutes: 60,
    });
    expect(status).toBe(200);
    return data.claimed as any[];
  }

  it('advertises one row for the sales order with every item, its files and checksums', async () => {
    const salesOrderId = uniqueSalesOrderId();
    const items = storyItems(salesOrderId);
    const { escalation } = await startSalesOrder(admin, salesOrderId);
    expect(escalation).toMatchObject({ role: ROLE.MANUFACTURING, metadata: { salesOrderId, units: 3 }, assigned_to: null });
    expect(parsed(escalation.envelope).files.map((f: any) => f.as)).toEqual(items.flatMap(({ orderId }) => [
      fileAlias(orderId, ASSET.FRAME), fileAlias(orderId, ASSET.PRESCRIPTION),
    ]));
    const payload = parsed(escalation.escalation_payload);
    expect(payload).toMatchObject({
      salesOrderId,
      signalKey: manufacturingKey(salesOrderId),
      profile: { printerModel: PROFILE_DEFAULTS.PRINTER_MODEL, filament: PROFILE_DEFAULTS.FILAMENT, nozzle: PROFILE_DEFAULTS.NOZZLE },
    });
    expect(payload.items.map((item: any) => [item.orderId, item.quantity])).toEqual(items.map((item) => [item.orderId, item.quantity]));
    for (const item of payload.items) {
      expect(item.frameStyle).toBe(ORDER_DEFAULTS.FRAME_STYLE);
      expect(item.assets.every((a: any) => /^[0-9a-f]{64}$/.test(a.sha256) && a.size > 0)).toBe(true);
    }
    await reportManufacturing(salesOrderId);
  });

  it('lets the site claim once, read signed files and report the bag, then ships on the pickup scan', async () => {
    const salesOrderId = uniqueSalesOrderId();
    const { workflowId, escalation } = await startSalesOrder(admin, salesOrderId);

    const claimed = await claimSalesOrder(salesOrderId);
    expect(claimed.map((row) => row.id)).toEqual([escalation.id]);
    expect(claimed[0].assigned_to).toBe(botId);
    expect(await claimSalesOrder(salesOrderId)).toEqual([]);

    const files = await site('GET', `/api/escalations/${escalation.id}/files`);
    expect(files.status).toBe(200);
    expect(files.data.files).toHaveLength(4);
    for (const file of files.data.files) {
      const orderId = String(file.as).replace(/-(frame|prescription)$/, '');
      expect(file.url).toContain(`orders/${orderId}/${file.name}`);
      expect(file.error).toBeUndefined();
    }

    expect((await reportManufacturing(salesOrderId)).status).toBe(200);
    const pickup = await pendingRow(admin, workflowId, ROLE.SHIPPING);
    expect(pickup.metadata).toMatchObject({ salesOrderId, carrier: ORDER_DEFAULTS.CARRIER });
    const scan = { carrierStatus: CARRIER_STATUS.PICKED_UP, scannedAt: new Date().toISOString() };
    expect((await site('POST', RESOLVE, { signalKey: pickupKey(salesOrderId), resolverPayload: scan })).status).toBe(200);
    expect(await workflowResult(admin, workflowId)).toEqual({ salesOrderId, status: ORDER_STATUS.SHIPPED });
  });

  it('answers a repeated report with 409 and a row resolved by the site', async () => {
    const salesOrderId = uniqueSalesOrderId();
    const { escalation } = await startSalesOrder(admin, salesOrderId);
    expect((await reportManufacturing(salesOrderId)).status).toBe(200);
    expect((await reportManufacturing(salesOrderId)).status).toBe(409);
    const row = await site('GET', `/api/escalations/${escalation.id}`);
    expect(row.data).toMatchObject({ status: 'resolved', metadata: { resolved_by: botId } });
  });

  it('reports a rejected sales order', async () => {
    const salesOrderId = uniqueSalesOrderId();
    const { workflowId } = await startSalesOrder(admin, salesOrderId);
    await reportManufacturing(salesOrderId, { completed: false, site: 'site-1', salesOrderId, units: [], notes: 'bagged 0 of 3 units' });
    expect((await workflowResult(admin, workflowId)).status).toBe(ORDER_STATUS.REJECTED);
  });

  it('expires a sales order no site reported, and the late report gets 409', async () => {
    const salesOrderId = uniqueSalesOrderId();
    const { workflowId, escalation } = await startSalesOrder(admin, salesOrderId, { timeout: '3s' });
    expect(await workflowResult(admin, workflowId)).toEqual({ salesOrderId, status: ORDER_STATUS.EXPIRED });
    expect([404, 409]).toContain((await reportManufacturing(salesOrderId)).status);
    const row = await waitFor('the expired row', async () => (await site('GET', `/api/escalations/${escalation.id}`)).data);
    expect(row.status).toBe('expired');
  });
});
