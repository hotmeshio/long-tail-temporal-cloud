import { BOOKING_PREFIX, BOOKING_REF_BY_SALES_ORDER, BOOKING_REF_FALLBACK } from '../modules/order-fixtures';
import type { Booking } from '../types/order';

/** Book the pickup of a sales order's bag. A stand-in for a carrier API: the reference follows from the sales order id. */
export async function bookCarrier(order: { salesOrderId: string; carrier: string }): Promise<Booking> {
  const digits = order.salesOrderId.replace(/\D/g, '');
  const bookingRef = BOOKING_REF_BY_SALES_ORDER[order.salesOrderId] ?? (digits ? `${BOOKING_PREFIX}${digits}` : BOOKING_REF_FALLBACK);
  return { salesOrderId: order.salesOrderId, carrier: order.carrier, bookingRef };
}
