import { executeChild, proxyActivities, workflowInfo } from '@temporalio/workflow';
import { conditional, type LTEnvelope } from '@hotmeshio/long-tail-temporal/workflow';

import type * as activities from '../activities';
import {
  ASSET, ESCALATION_SUBTYPE, ESCALATION_TYPE, ORDER_DEFAULTS, ORDER_FILE, ORDER_STATUS, PROFILE_DEFAULTS, ROLE, WAIT_TIMEOUT,
  fileAlias, itemWorkflowId, manufacturingKey,
} from '../modules/constants';
import type { ManufacturingOutcome, ManufacturingProfile, PreparedItem, SalesOrder, SalesOrderInput, SalesOrderResult } from '../types/order';
import { prepareItem } from './prepare-item';
import { shipOrder } from './ship-order';

const { bookCarrier } = proxyActivities<typeof activities>({ startToCloseTimeout: '1 minute' });

const profileOf = (input: SalesOrderInput): ManufacturingProfile => ({
  printerModel: input.profile?.printerModel || PROFILE_DEFAULTS.PRINTER_MODEL,
  filament: input.profile?.filament || PROFILE_DEFAULTS.FILAMENT,
  nozzle: input.profile?.nozzle || PROFILE_DEFAULTS.NOZZLE,
});

const unitsOf = (items: Array<{ quantity: number }>) => items.reduce((sum, item) => sum + item.quantity, 0);

/** Every item's two files, named so the site finds each by its order. */
const filesOf = (items: PreparedItem[]) => items.flatMap(({ orderId, frameStyle, files }) => [
  { path: files.frame.path, as: fileAlias(orderId, ASSET.FRAME), name: `${frameStyle}${ORDER_FILE.FRAME_SUFFIX}` },
  { path: files.prescription.path, as: fileAlias(orderId, ASSET.PRESCRIPTION), name: ORDER_FILE.PRESCRIPTION_JSON },
]);

/** Advertise the whole sales order to the sites and wait for one to report its bag. */
function awaitManufacturing(input: SalesOrderInput, items: PreparedItem[]) {
  const { salesOrderId, timeout = WAIT_TIMEOUT.MANUFACTURING } = input;
  const key = manufacturingKey(salesOrderId);
  const units = unitsOf(items);
  const order: SalesOrder = {
    salesOrderId,
    profile: profileOf(input),
    signalKey: key,
    items: items.map(({ files, confidence, reviewed, ...item }) => item),
  };
  return conditional<ManufacturingOutcome>(key, {
    role: ROLE.MANUFACTURING,
    type: ESCALATION_TYPE.MANUFACTURING,
    subtype: ESCALATION_SUBTYPE.AWAITING_MANUFACTURER,
    signalKey: key,
    description: `${salesOrderId} needs manufacturing (${units} ${units === 1 ? 'unit' : 'units'})`,
    metadata: {
      salesOrderId,
      units,
      orders: items.map((item) => item.orderId).join(', '),
      reviewed: items.some((item) => item.reviewed),
      printerModel: order.profile.printerModel,
    },
    data: { ...order },
    files: filesOf(items),
    timeout,
  });
}

/**
 * One sales order: prepare each item as its own child, hand the whole sales
 * order to a site in one manufacturing row, then ship its bag.
 */
export async function salesOrder(input: SalesOrderInput): Promise<SalesOrderResult> {
  const { salesOrderId, items, carrier = ORDER_DEFAULTS.CARRIER } = input;
  const { workflowId } = workflowInfo();

  // 1. Prepare every item at once: files, prescription, lens blank
  const results = await Promise.all(items.map((item) =>
    executeChild(prepareItem, { workflowId: itemWorkflowId(workflowId, item.orderId), args: [{ salesOrderId, item }] })));
  const stopped = results.flatMap((result) => (result.prepared ? [] : [{ orderId: result.orderId, status: result.status }]));
  if (stopped.length) return { salesOrderId, status: stopped[0].status, stopped };
  const prepared = results.flatMap((result) => (result.prepared ? [result.item] : []));

  // 2. Advertise manufacturing and wait for a site to report the bag
  const outcome = await awaitManufacturing(input, prepared);
  if (outcome === false) return { salesOrderId, status: ORDER_STATUS.EXPIRED };
  if (outcome === null) return { salesOrderId, status: ORDER_STATUS.CANCELLED };
  if (!outcome.completed) return { salesOrderId, status: ORDER_STATUS.REJECTED };

  // 3. Book the carrier and wait for the pickup scan
  const booking = await bookCarrier({ salesOrderId, carrier });
  return { salesOrderId, status: await shipOrder(booking) };
}

/** Invoked from Long Tail: the envelope carries the invoke form's fields. */
export async function salesOrderRequest(envelope: LTEnvelope<SalesOrderInput>) {
  return { data: await salesOrder(envelope.data) };
}
