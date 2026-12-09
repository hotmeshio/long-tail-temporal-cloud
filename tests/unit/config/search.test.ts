import { roles } from '../../../src/config/roles';
import { search } from '../../../src/config/search';

describe('search', () => {
  it('turns on the header search', () => {
    expect(search.enabled).toBe(true);
  });

  it('finds a sales order or an order by the facets the queues key their rows by', () => {
    expect(search.facets).toEqual(['salesOrderId', 'orderId']);
    for (const role of roles) expect(search.facets).toContain(role.entity_facet);
  });
});
