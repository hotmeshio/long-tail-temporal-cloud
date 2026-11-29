import { roles } from '../../../src/config/roles';
import { search } from '../../../src/config/search';

describe('search', () => {
  it('turns on the header search', () => {
    expect(search.enabled).toBe(true);
  });

  it('finds an order by the facet every queue keys its rows by', () => {
    expect(search.facets).toEqual(['orderId']);
    for (const role of roles) expect(search.facets).toContain(role.entity_facet);
  });
});
