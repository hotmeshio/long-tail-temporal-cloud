import type { LTStartConfig } from '@hotmeshio/long-tail';

/** The header search: find every row of a sales order or an order by its id. */
export const search: NonNullable<LTStartConfig['search']> = {
  enabled: true,
  facets: ['salesOrderId', 'orderId'],
};
