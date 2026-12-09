import { workers } from '../../../src/config/workers';
import { ORDER_DEFAULTS, PRESCRIPTION_QUALITY, PROFILE_DEFAULTS, ROLE, TASK_QUEUE, WORKFLOW } from '../../../src/modules/constants';
import * as workflows from '../../../src/workflows';

vi.mock('@temporalio/workflow', () => ({ proxyActivities: () => ({}), workflowInfo: vi.fn(), executeChild: vi.fn() }));
vi.mock('@hotmeshio/long-tail-temporal/workflow', () => ({ conditional: vi.fn() }));

type Field = { type?: string; default?: unknown; minimum?: number; 'x-lt-bind'?: string; 'x-lt-options'?: { value: string }[] };
type ItemsField = Field & { minItems: number; items: { required: string[]; properties: Record<string, Field> } };

describe('workers', () => {
  const entry = workers.find((w) => w.workflow === WORKFLOW.SALES_ORDER_REQUEST)!;
  const schema = entry.config!.inputSchema as { required: string[]; properties: Record<string, Field> };
  const items = schema.properties.items as ItemsField;

  it('registers the sales order workflow as invocable by the order clerk', () => {
    expect(entry.taskQueue).toBe(TASK_QUEUE);
    expect(entry.config).toMatchObject({ invocable: true, invocationRoles: [ROLE.ORDER_CLERK] });
  });

  it('asks for the sales order id and at least one item', () => {
    expect(schema.required).toEqual(['salesOrderId', 'items']);
    expect(items.type).toBe('array');
    expect(items.minItems).toBe(1);
    expect(schema.properties.carrier.default).toBe(ORDER_DEFAULTS.CARRIER);
  });

  it('takes each item as a row of an order id and a quantity, defaulting the rest', () => {
    expect(items.items.required).toEqual(['orderId', 'quantity']);
    expect(items.items.properties.quantity).toMatchObject({ type: 'integer', minimum: 1, default: 1 });
    expect(items.items.properties.frameStyle.default).toBe(ORDER_DEFAULTS.FRAME_STYLE);
  });

  it('offers each prescription copy quality per item, optional, so the order id decides by default', () => {
    const quality = items.items.properties.prescriptionQuality;
    expect(quality['x-lt-options']!.map((o) => o.value)).toEqual(Object.values(PRESCRIPTION_QUALITY));
    expect(quality.default).toBeUndefined();
  });

  it('binds the printer fields into the profile with defaults', () => {
    expect(schema.properties.printerModel).toMatchObject({ default: PROFILE_DEFAULTS.PRINTER_MODEL, 'x-lt-bind': 'profile.printerModel' });
    expect(schema.properties.filament).toMatchObject({ default: PROFILE_DEFAULTS.FILAMENT, 'x-lt-bind': 'profile.filament' });
    expect(schema.properties.nozzle).toMatchObject({ default: PROFILE_DEFAULTS.NOZZLE, 'x-lt-bind': 'profile.nozzle' });
  });

  it('names workflows the worker exports', () => {
    for (const worker of workers) expect(workflows).toHaveProperty(String(worker.workflow));
  });
});
