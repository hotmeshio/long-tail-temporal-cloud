import { roles } from '../../../src/config/roles';
import { CARRIER_STATUS, CHASE_OUTCOME, REVIEW_DECISION, ROLE } from '../../../src/modules/constants';

type Schema = { title?: string; required?: string[]; properties: Record<string, Record<string, any>>; [key: string]: unknown };
const roleOf = (name: string) => roles.find((r) => r.role === name)!;
const formOf = (name: string) => roleOf(name).form_schema as Schema;
const optionsOf = (field: Record<string, any>) => field['x-lt-options'].map((o: { value: string }) => o.value);

describe('roles', () => {
  it('declares the six queues an order moves through, each once', () => {
    expect(roles.map((r) => r.role)).toEqual(Object.values(ROLE));
    expect(new Set(roles.map((r) => r.role)).size).toBe(roles.length);
  });

  it('lists every field of every form in the order it shows', () => {
    for (const role of roles) {
      const form = role.form_schema as Schema;
      expect(form['x-lt-order']).toEqual(Object.keys(form.properties));
    }
  });

  it('gives every role a title and its own form', () => {
    for (const role of roles) {
      expect(role.title).toBeTruthy();
      expect((role.form_schema as Schema).title).toBeTruthy();
    }
  });

  it('shows the reviewer each parsed field bound to the answer the workflow reads', () => {
    const form = formOf(ROLE.PRESCRIPTION_REVIEWER);
    expect(form.required).toEqual(['decision', 'reason']);
    expect(form['x-lt-confidence']).toMatchObject({ facets: true });
    expect(form['x-lt-layout']).toBe('split');
    expect(form.properties.prescription).toMatchObject({ 'x-lt-widget': 'document', 'x-lt-source': 'file.prescription' });
    expect(form.properties.leftAxis['x-lt-bind']).toBe('left.axis');
    expect(form.properties.rightSphere['x-lt-bind']).toBe('right.sphere');
    expect(optionsOf(form.properties.decision)).toEqual(Object.values(REVIEW_DECISION));
    expect(form.properties.reason['x-lt-showIf']).toBe('resolver.decision=reject');
  });

  it('pairs each eye value left beside right, then the PD, the decision and the notes', () => {
    const form = formOf(ROLE.PRESCRIPTION_REVIEWER);
    const eyes = ['leftSphere', 'rightSphere', 'leftCylinder', 'rightCylinder', 'leftAxis', 'rightAxis', 'leftAdd', 'rightAdd'];
    const order = form['x-lt-order'] as string[];
    expect(order.slice(order.indexOf('leftSphere'), order.indexOf('leftSphere') + eyes.length)).toEqual(eyes);
    expect(order.slice(-4)).toEqual(['pd', 'decision', 'reason', 'notes']);
    for (const key of eyes) expect(form.properties[key]['x-lt-column-group']).toBe('eyes');
    for (const key of ['pd', 'decision', 'reason', 'notes']) expect(form.properties[key]['x-lt-column-group']).toBeUndefined();
    expect(form['x-lt-layout']).toBe('split');
  });

  it('enforces the review and order clerk forms', () => {
    expect(roleOf(ROLE.PRESCRIPTION_REVIEWER).enforce_schema).toBe(true);
    expect(roleOf(ROLE.ORDER_CLERK).enforce_schema).toBe(true);
    expect(formOf(ROLE.ORDER_CLERK).required).toEqual(['lotNumber']);
  });

  it('asks a site for what the manufacturing outcome carries', () => {
    const form = formOf(ROLE.MANUFACTURING);
    expect(form.required).toEqual(['completed', 'site']);
    expect(Object.keys(form.properties)).toEqual(['completed', 'site', 'bagKey', 'units', 'notes']);
  });

  it('offers the carrier and shipping clerk the answers the workflow branches on', () => {
    expect(optionsOf(formOf(ROLE.SHIPPING).properties.carrierStatus)).toEqual(Object.values(CARRIER_STATUS));
    expect(optionsOf(formOf(ROLE.SHIPPING_CLERK).properties.outcome)).toEqual(Object.values(CHASE_OUTCOME));
    expect(formOf(ROLE.CARE_AGENT).required).toEqual(['reply']);
  });

  it('lists review rows by order, and manufacturing and shipping rows by sales order', () => {
    const firstColumn = (name: string) => (roleOf(name).list_schema as { 'x-lt-columns': { value: string }[] })['x-lt-columns'][0].value;
    expect(firstColumn(ROLE.PRESCRIPTION_REVIEWER)).toBe('{{metadata.orderId}}');
    for (const name of [ROLE.MANUFACTURING, ROLE.SHIPPING]) expect(firstColumn(name)).toBe('{{metadata.salesOrderId}}');
  });

  it('puts the order path on the Pace Board as review, manufacturing, then shipping', () => {
    const path = roles.filter((r) => r.ops_visible);
    expect(path.map((r) => [r.role, r.parent_role])).toEqual([
      [ROLE.PRESCRIPTION_REVIEWER, undefined],
      [ROLE.MANUFACTURING, ROLE.PRESCRIPTION_REVIEWER],
      [ROLE.SHIPPING, ROLE.MANUFACTURING],
    ]);
    for (const step of path) {
      expect(step.sla_minutes).toBeGreaterThan(0);
      expect(step.target_per_hour).toBeGreaterThan(0);
      expect(step.priority_threshold_minutes).toBe(step.sla_minutes);
    }
  });

  it('makes the prescription reviewer the home board', () => {
    expect(roles.filter((r) => r.ops_home_default).map((r) => r.role)).toEqual([ROLE.PRESCRIPTION_REVIEWER]);
  });

  it('feeds the side queues into the step they return to', () => {
    expect(roleOf(ROLE.MANUFACTURING).upstream_roles).toEqual([ROLE.ORDER_CLERK]);
    expect(roleOf(ROLE.SHIPPING).upstream_roles).toEqual([ROLE.SHIPPING_CLERK]);
    for (const name of [ROLE.ORDER_CLERK, ROLE.CARE_AGENT, ROLE.SHIPPING_CLERK]) {
      expect(roleOf(name).ops_visible).toBeUndefined();
      expect(roleOf(name).sla_minutes).toBeGreaterThan(0);
    }
  });

  it('follows each order by its order id, and each sales order from manufacturing on by its sales order id', () => {
    const bySalesOrder: string[] = [ROLE.MANUFACTURING, ROLE.SHIPPING, ROLE.SHIPPING_CLERK];
    for (const role of roles) {
      const facet = bySalesOrder.includes(role.role) ? 'salesOrderId' : 'orderId';
      expect(role).toMatchObject({ entity_facet: facet, entity_state_source: 'role' });
    }
  });

  it('shows the units, the orders and whether a person checked a prescription on each manufacturing row', () => {
    const list = roleOf(ROLE.MANUFACTURING).list_schema as { 'x-lt-columns': { value: string }[] };
    expect(list['x-lt-columns'].map((c) => c.value)).toEqual(expect.arrayContaining(['{{metadata.units}}', '{{metadata.orders}}', '{{metadata.reviewed}}']));
  });
});
