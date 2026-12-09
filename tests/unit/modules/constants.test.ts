import {
  APP_ROLE, ASSET, BOT, LOG_EVENTS, ORDER_STATUS, PROFILE_DEFAULTS, ROLE, blankKey, chaseKey, fileAlias, itemWorkflowId, newCopyKey,
  orderFilePath, pickupKey, manufacturingKey, reviewKey, workflowIdFor,
} from '../../../src/modules/constants';

describe('constants', () => {
  it('derives the key a site resolves by from the sales order id', () => {
    expect(manufacturingKey('S-1001')).toBe('manufacturing-S-1001');
  });

  it('derives the pickup key, numbered for a rebooked pickup', () => {
    expect(pickupKey('S-1001')).toBe('shipping-S-1001');
    expect(pickupKey('S-1001', 2)).toBe('shipping-S-1001-2');
  });

  it('runs each item as a child named after its sales order and its order', () => {
    expect(workflowIdFor('S-1001')).toBe('sales-order-S-1001');
    expect(itemWorkflowId(workflowIdFor('S-1001'), 'A-1042')).toBe('sales-order-S-1001-A-1042');
  });

  it('gives every wait of one sales order and its items its own key', () => {
    const item = itemWorkflowId(workflowIdFor('S-1'), 'A-1');
    const keys = [reviewKey(item), newCopyKey(item), blankKey('A-1'), manufacturingKey('S-1'), pickupKey('S-1'), pickupKey('S-1', 2), chaseKey('S-1')];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('names each item\'s file among the sales order\'s files by its order', () => {
    expect(fileAlias('A-1042', ASSET.FRAME)).toBe('A-1042-frame');
    expect(fileAlias('A-1042', ASSET.PRESCRIPTION)).toBe('A-1042-prescription');
  });

  it('defaults the printers a sales order is made on', () => {
    expect(PROFILE_DEFAULTS).toEqual({ PRINTER_MODEL: 'P1S', FILAMENT: 'PLA', NOZZLE: '0.4' });
  });

  it('keeps an order\'s files under one prefix', () => {
    expect(orderFilePath('A-1', 'prescription.json')).toBe('orders/A-1/prescription.json');
  });

  it('names the files a site reads', () => {
    expect(ASSET).toEqual({ FRAME: 'frame', PRESCRIPTION: 'prescription' });
  });

  it('names every log event under one prefix', () => {
    for (const event of Object.values(LOG_EVENTS)) expect(event).toMatch(/^cloud\./);
  });

  it('has distinct roles and statuses', () => {
    expect(new Set(Object.values(APP_ROLE)).size).toBe(3);
    expect(new Set(Object.values(ROLE)).size).toBe(6);
    expect(new Set(Object.values(ORDER_STATUS)).size).toBe(7);
  });

  it('gives each bot its own name, so one key never retires another', () => {
    expect(new Set(Object.values(BOT)).size).toBe(3);
    expect(BOT.SITE).toBe('site-1');
  });
});
