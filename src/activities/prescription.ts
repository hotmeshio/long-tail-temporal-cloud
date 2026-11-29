import type { PrescriptionQuality } from '../modules/constants';
import { CLEAR_PARSE, PARSE_BY_ORDER, PARSE_BY_QUALITY } from '../modules/order-fixtures';
import type { PrescriptionParse } from '../types/order';

/**
 * Read the prescription. A stand-in for a model call: the chosen copy quality
 * decides the answer, else each order has a fixed one.
 */
export async function parsePrescription(order: { orderId: string; quality?: PrescriptionQuality | null }): Promise<PrescriptionParse> {
  if (order.quality) return PARSE_BY_QUALITY[order.quality];
  return PARSE_BY_ORDER[order.orderId] ?? CLEAR_PARSE;
}
