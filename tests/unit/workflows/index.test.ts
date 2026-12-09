vi.mock('@temporalio/workflow', () => ({ proxyActivities: () => ({}), workflowInfo: vi.fn() }));
vi.mock('@hotmeshio/long-tail-temporal/workflow', () => ({ conditional: vi.fn() }));

import { WORKFLOW } from '../../../src/modules/constants';
import * as workflows from '../../../src/workflows';

describe('workflows', () => {
  it('exports the sales order workflow, its invocable entry and the item child', () => {
    expect(Object.keys(workflows).sort()).toEqual(['salesOrder', WORKFLOW.SALES_ORDER_REQUEST, WORKFLOW.PREPARE_ITEM].sort());
  });
});
