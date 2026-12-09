const { conditional, executeChild, acts } = vi.hoisted(() => ({
  conditional: vi.fn(),
  executeChild: vi.fn(),
  acts: { bookCarrier: vi.fn() },
}));
vi.mock('@temporalio/workflow', () => ({
  proxyActivities: () => acts,
  executeChild,
  workflowInfo: () => ({ workflowId: 'sales-order-S-1001' }),
}));
vi.mock('@hotmeshio/long-tail-temporal/workflow', () => ({ conditional }));

import { ASSET, CARRIER_STATUS, ORDER_DEFAULTS, ORDER_STATUS, PROFILE_DEFAULTS, ROLE, WAIT_TIMEOUT } from '../../../src/modules/constants';
import type { PreparedItem, PrepareResult } from '../../../src/types/order';
import { prepareItem } from '../../../src/workflows/prepare-item';
import { salesOrder, salesOrderRequest } from '../../../src/workflows/sales-order';

const file = (path: string) => ({ path, sha256: 'a'.repeat(64), size: 10 });
const prepared = (orderId: string, quantity: number): PreparedItem => ({
  orderId, quantity, frameStyle: 'round-48', lensMaterial: 'polycarbonate', coating: 'anti-glare', lotNumber: 'LOT-4417',
  prescription: { right: { sphere: 0, cylinder: 0, axis: 0, add: 0 }, left: { sphere: 0, cylinder: 0, axis: 0, add: 0 }, pd: 63 },
  assets: [{ as: ASSET.FRAME, sha256: 'a'.repeat(64), size: 10 }, { as: ASSET.PRESCRIPTION, sha256: 'a'.repeat(64), size: 10 }],
  files: { frame: file(`orders/${orderId}/round-48.gcode.3mf`), prescription: file(`orders/${orderId}/prescription.json`) },
  confidence: 0.96,
  reviewed: orderId === 'A-1043',
});
const INPUT = { salesOrderId: 'S-1001', items: [{ orderId: 'A-1042', quantity: 2 }, { orderId: 'A-1043', quantity: 1 }] };
const OUTCOME = { completed: true, site: 'site-1', salesOrderId: 'S-1001', units: ['A-1042-1', 'A-1042-2', 'A-1043-1'] };
const SCAN = { carrierStatus: CARRIER_STATUS.PICKED_UP, scannedAt: '2026-01-01T00:00:00Z' };
const ready = (orderId: string, quantity: number): PrepareResult => ({ prepared: true, item: prepared(orderId, quantity) });

beforeEach(() => {
  conditional.mockReset();
  executeChild.mockReset();
  acts.bookCarrier.mockReset();
  executeChild.mockImplementation(async (_fn, opts: { args: [{ item: { orderId: string; quantity: number } }] }) => {
    const { orderId, quantity } = opts.args[0].item;
    return ready(orderId, quantity);
  });
  acts.bookCarrier.mockResolvedValue({ salesOrderId: 'S-1001', carrier: ORDER_DEFAULTS.CARRIER, bookingRef: 'BK-1' });
});

describe('salesOrder', () => {
  it('prepares each item as its own child run of the sales order', async () => {
    conditional.mockResolvedValueOnce(OUTCOME).mockResolvedValueOnce(SCAN);
    await salesOrder(INPUT);
    expect(executeChild).toHaveBeenCalledTimes(2);
    expect(executeChild).toHaveBeenCalledWith(prepareItem, { workflowId: 'sales-order-S-1001-A-1042', args: [{ salesOrderId: 'S-1001', item: INPUT.items[0] }] });
    expect(executeChild).toHaveBeenCalledWith(prepareItem, { workflowId: 'sales-order-S-1001-A-1043', args: [{ salesOrderId: 'S-1001', item: INPUT.items[1] }] });
  });

  it('ships the bag after manufacturing and the pickup scan', async () => {
    conditional.mockResolvedValueOnce(OUTCOME).mockResolvedValueOnce(SCAN);
    expect(await salesOrder(INPUT)).toEqual({ salesOrderId: 'S-1001', status: ORDER_STATUS.SHIPPED });
    expect(conditional.mock.calls.map((call) => call[1].role)).toEqual([ROLE.MANUFACTURING, ROLE.SHIPPING]);
    expect(acts.bookCarrier).toHaveBeenCalledWith({ salesOrderId: 'S-1001', carrier: ORDER_DEFAULTS.CARRIER });
    expect(conditional.mock.calls[1][0]).toBe('shipping-S-1001');
  });

  it('advertises one manufacturing row for the whole sales order', async () => {
    conditional.mockResolvedValueOnce(OUTCOME).mockResolvedValueOnce(SCAN);
    await salesOrder(INPUT);
    const [key, wait] = conditional.mock.calls[0];
    expect(key).toBe('manufacturing-S-1001');
    expect(wait).toMatchObject({
      signalKey: 'manufacturing-S-1001',
      description: 'S-1001 needs manufacturing (3 units)',
      timeout: WAIT_TIMEOUT.MANUFACTURING,
      metadata: { salesOrderId: 'S-1001', units: 3, orders: 'A-1042, A-1043', reviewed: true, printerModel: PROFILE_DEFAULTS.PRINTER_MODEL },
    });
    expect(wait.data.profile).toEqual({ printerModel: PROFILE_DEFAULTS.PRINTER_MODEL, filament: PROFILE_DEFAULTS.FILAMENT, nozzle: PROFILE_DEFAULTS.NOZZLE });
    expect(wait.data.items).toHaveLength(2);
    for (const item of wait.data.items) {
      expect(item).not.toHaveProperty('files');
      expect(item).not.toHaveProperty('confidence');
      expect(item).not.toHaveProperty('reviewed');
    }
    expect(wait.data.items[0]).toMatchObject({ orderId: 'A-1042', quantity: 2, lotNumber: 'LOT-4417' });
  });

  it('names each item\'s files by its order', async () => {
    conditional.mockResolvedValueOnce(OUTCOME).mockResolvedValueOnce(SCAN);
    await salesOrder(INPUT);
    expect(conditional.mock.calls[0][1].files.map((f: { as: string; path: string }) => [f.as, f.path])).toEqual([
      ['A-1042-frame', 'orders/A-1042/round-48.gcode.3mf'],
      ['A-1042-prescription', 'orders/A-1042/prescription.json'],
      ['A-1043-frame', 'orders/A-1043/round-48.gcode.3mf'],
      ['A-1043-prescription', 'orders/A-1043/prescription.json'],
    ]);
  });

  it('passes the caller\'s profile, carrier and deadline through', async () => {
    conditional.mockResolvedValueOnce(OUTCOME).mockResolvedValueOnce(SCAN);
    await salesOrder({ ...INPUT, carrier: 'Other', timeout: '3s', profile: { filament: 'PETG' } });
    const wait = conditional.mock.calls[0][1];
    expect(wait.timeout).toBe('3s');
    expect(wait.data.profile).toEqual({ printerModel: PROFILE_DEFAULTS.PRINTER_MODEL, filament: 'PETG', nozzle: PROFILE_DEFAULTS.NOZZLE });
    expect(acts.bookCarrier).toHaveBeenCalledWith({ salesOrderId: 'S-1001', carrier: 'Other' });
  });

  it('stops before manufacturing when an item stops, with each stopped item', async () => {
    executeChild.mockResolvedValueOnce(ready('A-1042', 2)).mockResolvedValueOnce({ prepared: false, orderId: 'A-1043', status: ORDER_STATUS.HELD });
    expect(await salesOrder(INPUT)).toEqual({
      salesOrderId: 'S-1001', status: ORDER_STATUS.HELD, stopped: [{ orderId: 'A-1043', status: ORDER_STATUS.HELD }],
    });
    expect(conditional).not.toHaveBeenCalled();
  });

  it.each([
    [false, ORDER_STATUS.EXPIRED], [null, ORDER_STATUS.CANCELLED], [{ completed: false, site: 'site-1' }, ORDER_STATUS.REJECTED],
  ])('ends as the manufacturing answer %j says', async (answer, status) => {
    conditional.mockResolvedValueOnce(answer);
    expect(await salesOrder(INPUT)).toEqual({ salesOrderId: 'S-1001', status });
    expect(acts.bookCarrier).not.toHaveBeenCalled();
  });

  it('fails when a child fails', async () => {
    executeChild.mockRejectedValue(new Error('child failed'));
    await expect(salesOrder(INPUT)).rejects.toThrow('child failed');
  });
});

describe('salesOrderRequest', () => {
  it('runs the sales order from the envelope and wraps the result', async () => {
    conditional.mockResolvedValueOnce(OUTCOME).mockResolvedValueOnce(SCAN);
    expect(await salesOrderRequest({ data: INPUT } as never)).toEqual({ data: { salesOrderId: 'S-1001', status: ORDER_STATUS.SHIPPED } });
  });
});
