import type { LTStartConfig } from '@hotmeshio/long-tail';

/** The header search: find every row of an order by its id. */
export const search: NonNullable<LTStartConfig['search']> = {
  enabled: true,
  facets: ['orderId'],
};
