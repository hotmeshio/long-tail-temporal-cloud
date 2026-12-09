import type { LTStartConfig } from '@hotmeshio/long-tail';

import { ORDER_DEFAULTS, PRESCRIPTION_QUALITY, PROFILE_DEFAULTS, ROLE, TASK_QUEUE, WAIT_TIMEOUT, WORKFLOW } from '../modules/constants';

const QUALITY_OPTIONS = [
  { value: PRESCRIPTION_QUALITY.CLEAN, label: 'Clean' },
  { value: PRESCRIPTION_QUALITY.FOLDED, label: 'Folded across the left eye' },
  { value: PRESCRIPTION_QUALITY.SMUDGED, label: 'Smudged right add' },
  { value: PRESCRIPTION_QUALITY.HANDWRITTEN, label: 'Handwritten PD' },
  { value: PRESCRIPTION_QUALITY.FAINT, label: 'Faint fax' },
];

/** The Temporal workflows Long Tail can invoke. The Temporal worker runs them; Long Tail starts them by name. */
export const workers: NonNullable<LTStartConfig['workers']> = [
  {
    taskQueue: TASK_QUEUE,
    workflow: WORKFLOW.SALES_ORDER_REQUEST,
    config: {
      invocable: true,
      description: 'Take a sales order from each prescription through manufacturing at a site to the carrier pickup of its bag',
      invocationRoles: [ROLE.ORDER_CLERK],
      inputSchema: {
        type: 'object',
        'x-lt-order': ['salesOrderId', 'items', 'carrier', 'printerModel', 'filament', 'nozzle', 'timeout'],
        properties: {
          salesOrderId: { type: 'string', title: 'Sales order id' },
          items: {
            type: 'array',
            title: 'Items',
            minItems: 1,
            maxItems: 20,
            'x-lt-add-label': 'Add an item',
            'x-lt-item-key': 'orderId',
            items: {
              type: 'object',
              required: ['orderId', 'quantity'],
              'x-lt-order': ['orderId', 'quantity', 'frameStyle', 'lensMaterial', 'coating', 'prescriptionQuality'],
              properties: {
                orderId: { type: 'string', title: 'Order id', 'x-lt-width': 'sm' },
                quantity: { type: 'integer', title: 'Qty', minimum: 1, maximum: 12, default: 1, 'x-lt-width': 'xs' },
                frameStyle: { type: 'string', title: 'Frame style', default: ORDER_DEFAULTS.FRAME_STYLE },
                lensMaterial: { type: 'string', title: 'Lens material', default: ORDER_DEFAULTS.LENS_MATERIAL },
                coating: { type: 'string', title: 'Coating', default: ORDER_DEFAULTS.COATING },
                prescriptionQuality: { type: 'string', title: 'Prescription copy', 'x-lt-options': QUALITY_OPTIONS },
              },
            },
          },
          carrier: { type: 'string', title: 'Carrier', default: ORDER_DEFAULTS.CARRIER },
          printerModel: { type: 'string', title: 'Printer model', default: PROFILE_DEFAULTS.PRINTER_MODEL, 'x-lt-bind': 'profile.printerModel' },
          filament: { type: 'string', title: 'Filament', default: PROFILE_DEFAULTS.FILAMENT, 'x-lt-bind': 'profile.filament' },
          nozzle: {
            type: 'string',
            title: 'Nozzle',
            description: 'Every unit is printed on a printer with this model, filament and nozzle.',
            default: PROFILE_DEFAULTS.NOZZLE,
            'x-lt-bind': 'profile.nozzle',
          },
          timeout: { type: 'string', title: 'Site deadline, such as 7d', default: WAIT_TIMEOUT.MANUFACTURING },
        },
        required: ['salesOrderId', 'items'],
      },
    },
  },
];
