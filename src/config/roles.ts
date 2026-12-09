import type { LTRoleConfig } from '@hotmeshio/long-tail';

import { ASSET, CARRIER_STATUS, CHASE_OUTCOME, REVIEW_DECISION, ROLE } from '../modules/constants';

const EYES = 'eyes';

/** One eye's value; the pair renders left beside right. */
const eye = (title: string, bind: string) => ({ type: 'number', title, 'x-lt-bind': bind, 'x-lt-column-group': EYES });

/** Every queue follows the order through its rows. */
const ORDER = { entity_facet: 'orderId', entity_state_source: 'role' } as const;
const SALES_ORDER = { entity_facet: 'salesOrderId', entity_state_source: 'role' } as const;

/** One step of the order's path on the Pace Board: its prior step and its targets. */
const step = (after: string | null, slaMinutes: number, perHour: number, workers = 1) => ({
  ops_visible: true,
  ...(after ? { parent_role: after } : {}),
  sla_minutes: slaMinutes,
  target_per_hour: perHour,
  worker_count: workers,
  priority_threshold_minutes: slaMinutes,
});

/** A queue beside the path: its rows age against an SLA but it is not a step. */
const aside = (slaMinutes: number) => ({ sla_minutes: slaMinutes, priority_threshold_minutes: slaMinutes });

export const PRESCRIPTION_REVIEW_FORM = {
  title: 'Review this prescription',
  'x-lt-layout': 'split',
  'x-lt-confidence': {
    tranches: [
      { below: 0.6, label: 'Low', tone: 'error' },
      { below: 0.85, label: 'Check', tone: 'warning' },
    ],
    facets: true,
  },
  'x-lt-order': [
    'prescription', 'orderId', 'confidence', 'summary',
    'leftSphere', 'rightSphere', 'leftCylinder', 'rightCylinder',
    'leftAxis', 'rightAxis', 'leftAdd', 'rightAdd',
    'pd', 'decision', 'reason', 'notes',
  ],
  required: ['decision', 'reason'],
  properties: {
    prescription: {
      type: 'string',
      title: 'Prescription',
      description: 'The prescription as received.',
      'x-lt-widget': 'document',
      'x-lt-source': `file.${ASSET.PRESCRIPTION}`,
    },
    orderId: { type: 'string', title: 'Order', readOnly: true },
    confidence: { type: 'number', title: 'Parse confidence', readOnly: true },
    summary: { type: 'string', title: "Model's note", readOnly: true },
    leftSphere: eye('Left sphere', 'left.sphere'),
    rightSphere: eye('Right sphere', 'right.sphere'),
    leftCylinder: eye('Left cylinder', 'left.cylinder'),
    rightCylinder: eye('Right cylinder', 'right.cylinder'),
    leftAxis: eye('Left axis', 'left.axis'),
    rightAxis: eye('Right axis', 'right.axis'),
    leftAdd: eye('Left add', 'left.add'),
    rightAdd: eye('Right add', 'right.add'),
    pd: { type: 'number', title: 'PD' },
    decision: {
      type: 'string',
      title: 'Decision',
      'x-lt-options': [
        { value: REVIEW_DECISION.APPROVE, label: 'Confirm' },
        { value: REVIEW_DECISION.REJECT, label: 'Ask for a clearer copy' },
      ],
    },
    reason: {
      type: 'string',
      format: 'textarea',
      title: 'What is unreadable',
      'x-lt-showIf': `resolver.decision=${REVIEW_DECISION.REJECT}`,
    },
    notes: { type: 'string', format: 'textarea', title: 'Notes' },
  },
};

export const PRESCRIPTION_REVIEW_LIST = {
  'x-lt-layout': 'facet-table',
  'x-lt-columns': [
    { label: 'Order', value: '{{metadata.orderId}}', priority: 1 },
    { label: 'Confidence', value: '{{metadata.confidence}}', priority: 2 },
    { label: 'Claimed by', value: '{{escalation.assigned_to}}', format: 'user', priority: 2 },
    { label: 'Waiting', value: '{{escalation.created_at}}', format: 'age' },
  ],
};

export const CUSTOMER_CARE_FORM = {
  title: 'Ask for a new copy',
  required: ['reply'],
  'x-lt-order': ['orderId', 'reply'],
  properties: {
    orderId: { type: 'string', title: 'Order', readOnly: true },
    reply: { type: 'string', format: 'textarea', title: 'What the customer said' },
  },
};

export const ORDER_DESK_FORM = {
  title: 'Which lens blank lot fills this order?',
  description: 'Name a substitute lot or the restock lot that covers this prescription.',
  required: ['lotNumber'],
  'x-lt-order': ['lotNumber', 'note'],
  properties: {
    lotNumber: { type: 'string', title: 'Lens blank lot', description: 'The lot number, for example LOT-4417' },
    note: { type: 'string', format: 'textarea', title: 'Note' },
  },
};

export const MANUFACTURING_FORM = {
  title: 'Report manufacturing',
  required: ['completed', 'site'],
  'x-lt-order': ['completed', 'site', 'bagKey', 'units', 'notes'],
  properties: {
    completed: { type: 'boolean', title: 'Completed', default: true },
    site: { type: 'string', title: 'Site' },
    bagKey: { type: 'string', title: 'Bag' },
    units: { type: 'array', title: 'Units in the bag', items: { type: 'string' } },
    notes: { type: 'string', format: 'textarea', title: 'Notes' },
  },
};

export const MANUFACTURING_LIST = {
  'x-lt-layout': 'facet-table',
  'x-lt-columns': [
    { label: 'Sales order', value: '{{metadata.salesOrderId}}', priority: 1 },
    { label: 'Units', value: '{{metadata.units}}', priority: 1 },
    { label: 'Orders', value: '{{metadata.orders}}', priority: 2 },
    { label: 'Printer', value: '{{metadata.printerModel}}', priority: 2 },
    { label: 'Checked by a person', value: '{{metadata.reviewed}}', priority: 2 },
    { label: 'Claimed by', value: '{{escalation.assigned_to}}', format: 'user', priority: 2 },
    { label: 'Waiting', value: '{{escalation.created_at}}', format: 'age' },
  ],
};

export const CARRIER_PICKUP_FORM = {
  title: 'Confirm the carrier pickup',
  required: ['carrierStatus', 'scannedAt'],
  'x-lt-order': ['carrierStatus', 'scannedAt', 'refusalNote'],
  properties: {
    carrierStatus: {
      type: 'string',
      title: 'Carrier status',
      'x-lt-options': [
        { value: CARRIER_STATUS.PICKED_UP, label: 'Picked up' },
        { value: CARRIER_STATUS.REFUSED, label: 'Refused' },
      ],
    },
    scannedAt: { type: 'string', format: 'date-time', title: 'Scanned at' },
    refusalNote: {
      type: 'string',
      format: 'textarea',
      title: 'Why the carrier refused it',
      'x-lt-showIf': `resolver.carrierStatus=${CARRIER_STATUS.REFUSED}`,
    },
  },
};

export const CARRIER_PICKUP_LIST = {
  'x-lt-layout': 'facet-table',
  'x-lt-columns': [
    { label: 'Sales order', value: '{{metadata.salesOrderId}}', priority: 1 },
    { label: 'Carrier', value: '{{metadata.carrier}}', priority: 2 },
    { label: 'Booking', value: '{{metadata.bookingRef}}', priority: 2 },
    { label: 'Waiting', value: '{{escalation.created_at}}', format: 'age' },
  ],
};

export const SHIPPING_DESK_FORM = {
  title: 'Chase the carrier',
  required: ['outcome', 'pickupAt'],
  'x-lt-order': ['outcome', 'pickupAt', 'note'],
  properties: {
    outcome: {
      type: 'string',
      title: 'Outcome',
      'x-lt-options': [
        { value: CHASE_OUTCOME.REBOOKED, label: 'Rebooked the pickup' },
        { value: CHASE_OUTCOME.CANCELLED, label: 'Cancel the shipment' },
      ],
    },
    pickupAt: {
      type: 'string',
      format: 'date-time',
      title: 'New pickup time',
      'x-lt-showIf': `resolver.outcome=${CHASE_OUTCOME.REBOOKED}`,
    },
    note: { type: 'string', format: 'textarea', title: 'Note' },
  },
};

/** The queues an order moves through. Each role owns the form its rows are closed with. */
export const roles: LTRoleConfig[] = [
  {
    role: ROLE.PRESCRIPTION_REVIEWER,
    title: 'Prescription reviewer',
    form_schema: PRESCRIPTION_REVIEW_FORM,
    list_schema: PRESCRIPTION_REVIEW_LIST,
    enforce_schema: true,
    ops_home_default: true,
    ...ORDER,
    ...step(null, 30, 4),
    properties: {
      on_cancel: 'The order goes to the care agent to ask the customer for a new copy.',
      on_timeout: 'The order stays on hold.',
      worked_by: 'both',
    },
  },
  {
    role: ROLE.CARE_AGENT,
    title: 'Care agent',
    form_schema: CUSTOMER_CARE_FORM,
    ...ORDER,
    ...aside(24 * 60),
  },
  {
    role: ROLE.ORDER_CLERK,
    title: 'Order clerk',
    form_schema: ORDER_DESK_FORM,
    enforce_schema: true,
    ...ORDER,
    ...aside(4 * 60),
  },
  {
    role: ROLE.MANUFACTURING,
    title: 'Manufacturing',
    description: 'Sales orders waiting for a manufacturer to make them',
    form_schema: MANUFACTURING_FORM,
    list_schema: MANUFACTURING_LIST,
    ...SALES_ORDER,
    ...step(ROLE.PRESCRIPTION_REVIEWER, 120, 4),
    upstream_roles: [ROLE.ORDER_CLERK],
  },
  {
    role: ROLE.SHIPPING,
    title: 'Shipping',
    form_schema: CARRIER_PICKUP_FORM,
    list_schema: CARRIER_PICKUP_LIST,
    ...SALES_ORDER,
    ...step(ROLE.MANUFACTURING, 24 * 60, 4),
    upstream_roles: [ROLE.SHIPPING_CLERK],
  },
  {
    role: ROLE.SHIPPING_CLERK,
    title: 'Shipping clerk',
    form_schema: SHIPPING_DESK_FORM,
    ...SALES_ORDER,
    ...aside(4 * 60),
  },
];
