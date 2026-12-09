import { bookCarrier } from '../../../src/activities/carrier';
import { BOOKING_REF_FALLBACK, SAMPLE_SALES_ORDER_ID } from '../../../src/modules/order-fixtures';

describe('bookCarrier', () => {
  it('books the sample sales order under its story reference', async () => {
    expect(await bookCarrier({ salesOrderId: SAMPLE_SALES_ORDER_ID, carrier: 'Acme Freight' }))
      .toEqual({ salesOrderId: SAMPLE_SALES_ORDER_ID, carrier: 'Acme Freight', bookingRef: 'BK-311' });
  });

  it('derives the reference from the digits of any other sales order id', async () => {
    expect((await bookCarrier({ salesOrderId: 'S-1002', carrier: 'Acme Freight' })).bookingRef).toBe('BK-1002');
  });

  it('gives the same sales order the same reference each time', async () => {
    const first = await bookCarrier({ salesOrderId: 'S-77', carrier: 'c' });
    expect(await bookCarrier({ salesOrderId: 'S-77', carrier: 'c' })).toEqual(first);
  });

  it('falls back when the sales order id has no digits', async () => {
    expect((await bookCarrier({ salesOrderId: 'SMOKE', carrier: 'c' })).bookingRef).toBe(BOOKING_REF_FALLBACK);
  });
});
