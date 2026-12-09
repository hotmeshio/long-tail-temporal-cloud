const { conditional, acts } = vi.hoisted(() => ({
  conditional: vi.fn(),
  acts: { stageOrderFiles: vi.fn(), parsePrescription: vi.fn(), savePrescription: vi.fn(), findLensBlank: vi.fn() },
}));
vi.mock('@temporalio/workflow', () => ({ proxyActivities: () => acts, workflowInfo: () => ({ workflowId: 'sales-order-S-1-A-1' }) }));
vi.mock('@hotmeshio/long-tail-temporal/workflow', () => ({ conditional }));

import { ASSET, ORDER_DEFAULTS, ORDER_STATUS, PRESCRIPTION_QUALITY, REVIEW_DECISION, ROLE } from '../../../src/modules/constants';
import { CLEAR_PARSE, PARSE_BY_ORDER, SAMPLE_ORDER_ID, SAMPLE_PRESCRIPTION } from '../../../src/modules/order-fixtures';
import { prepareItem } from '../../../src/workflows/prepare-item';

const file = (path: string) => ({ path, sha256: 'a'.repeat(64), size: 10 });
const FRAME = file('orders/A-1/round-48.gcode.3mf');
const SAVED = file('orders/A-1/prescription.json');
const ITEM = { orderId: 'A-1', quantity: 2 };
const prepare = (item: Record<string, unknown> = {}) => prepareItem({ salesOrderId: 'S-1', item: { ...ITEM, ...item } });
const waitsIn = () => conditional.mock.calls.map((call) => call[1].role);

beforeEach(() => {
  conditional.mockReset();
  for (const act of Object.values(acts)) act.mockReset();
  acts.stageOrderFiles.mockResolvedValue({ prescription: file('orders/A-1/prescription.pdf'), frame: FRAME });
  acts.parsePrescription.mockResolvedValue(CLEAR_PARSE);
  acts.savePrescription.mockResolvedValue(SAVED);
  acts.findLensBlank.mockResolvedValue({ lotNumber: 'LOT-4417' });
});

describe('prepareItem', () => {
  it('prepares a clearly read item without a review', async () => {
    const result = await prepare();
    expect(conditional).not.toHaveBeenCalled();
    expect(result).toEqual({
      prepared: true,
      item: {
        orderId: 'A-1', quantity: 2, frameStyle: ORDER_DEFAULTS.FRAME_STYLE, lensMaterial: ORDER_DEFAULTS.LENS_MATERIAL,
        coating: ORDER_DEFAULTS.COATING, lotNumber: 'LOT-4417', prescription: CLEAR_PARSE.values,
        assets: [
          { as: ASSET.FRAME, sha256: FRAME.sha256, size: FRAME.size },
          { as: ASSET.PRESCRIPTION, sha256: SAVED.sha256, size: SAVED.size },
        ],
        files: { frame: FRAME, prescription: SAVED },
        confidence: CLEAR_PARSE.confidence,
        reviewed: false,
      },
    });
  });

  it('passes the item\'s choices through', async () => {
    await prepare({ frameStyle: 'aviator-52', lensMaterial: 'high-index', prescriptionQuality: PRESCRIPTION_QUALITY.SMUDGED });
    expect(acts.stageOrderFiles).toHaveBeenCalledWith({ orderId: 'A-1', frameStyle: 'aviator-52' });
    expect(acts.parsePrescription).toHaveBeenCalledWith({ orderId: 'A-1', quality: PRESCRIPTION_QUALITY.SMUDGED });
    expect(acts.findLensBlank).toHaveBeenCalledWith({ orderId: 'A-1', lensMaterial: 'high-index', coating: ORDER_DEFAULTS.COATING });
  });

  it('sends a low-confidence read to review with the item and sales order, and saves what the reviewer confirmed', async () => {
    acts.parsePrescription.mockResolvedValue(PARSE_BY_ORDER[SAMPLE_ORDER_ID]);
    const corrected = { ...SAMPLE_PRESCRIPTION, pd: 64 };
    conditional.mockResolvedValueOnce({ decision: REVIEW_DECISION.APPROVE, ...corrected, $resolution: { escalationId: 'e1', resolvedBy: 'user-9' } });
    const result = await prepare();
    expect(waitsIn()).toEqual([ROLE.PRESCRIPTION_REVIEWER]);
    expect(conditional.mock.calls[0][1].metadata).toMatchObject({ orderId: 'A-1', salesOrderId: 'S-1' });
    expect(acts.savePrescription).toHaveBeenCalledWith({ orderId: 'A-1', prescription: corrected, reviewedBy: 'user-9' });
    expect(result).toMatchObject({ prepared: true, item: { reviewed: true, prescription: corrected } });
  });

  it('stops with the review\'s status when the review does not confirm', async () => {
    acts.parsePrescription.mockResolvedValue(PARSE_BY_ORDER[SAMPLE_ORDER_ID]);
    conditional.mockResolvedValueOnce(false);
    expect(await prepare()).toEqual({ prepared: false, orderId: 'A-1', status: ORDER_STATUS.EXPIRED });
    expect(acts.savePrescription).not.toHaveBeenCalled();
  });

  it('asks the order clerk for a lot when stock has none', async () => {
    acts.findLensBlank.mockResolvedValue(null);
    conditional.mockResolvedValueOnce({ lotNumber: 'LOT-9' });
    const result = await prepare();
    const [key, wait] = conditional.mock.calls[0];
    expect(key).toBe('blank-A-1');
    expect(wait).toMatchObject({ role: ROLE.ORDER_CLERK, metadata: { orderId: 'A-1', salesOrderId: 'S-1', lensMaterial: ORDER_DEFAULTS.LENS_MATERIAL } });
    expect(result).toMatchObject({ prepared: true, item: { lotNumber: 'LOT-9' } });
  });

  it.each([[false], [null]])('holds the item when the order clerk answers %s', async (answer) => {
    acts.findLensBlank.mockResolvedValue(null);
    conditional.mockResolvedValueOnce(answer);
    expect(await prepare()).toEqual({ prepared: false, orderId: 'A-1', status: ORDER_STATUS.HELD });
  });

  it('fails when an activity fails', async () => {
    acts.stageOrderFiles.mockRejectedValue(new Error('storage is down'));
    await expect(prepare()).rejects.toThrow('storage is down');
  });
});
