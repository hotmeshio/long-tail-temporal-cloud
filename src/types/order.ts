import type { AssetName, OrderStatus, PrescriptionQuality } from '../modules/constants';

export interface Eye {
  sphere: number;
  cylinder: number;
  axis: number;
  add: number;
}

export interface Prescription {
  right: Eye;
  left: Eye;
  pd: number;
}

/** What the parser read, with a 0 to 1 score per field in the same shape. */
export interface PrescriptionParse {
  values: Prescription;
  scores: Prescription;
  confidence: number;
  summary: string;
}

/** A file in storage with the checksum a reader verifies. */
export interface StoredFile {
  path: string;
  sha256: string;
  size: number;
}

export interface OrderFiles {
  prescription: StoredFile;
  frame: StoredFile;
}

export interface LensBlank {
  lotNumber: string;
  lensMaterial: string;
  coating: string;
}

export interface Booking {
  salesOrderId: string;
  carrier: string;
  bookingRef: string;
}

/** What every printer serving a sales order must have. The site reserves printers by it. */
export interface ManufacturingProfile {
  printerModel: string;
  filament: string;
  nozzle: string;
}

/** One line of a sales order: an order and how many copies of it to make. */
export interface SalesOrderItemInput {
  orderId: string;
  quantity: number;
  frameStyle?: string;
  lensMaterial?: string;
  coating?: string;
  /** The prescription copy to read; omitted, the order id decides. */
  prescriptionQuality?: PrescriptionQuality | null;
}

export interface SalesOrderInput {
  salesOrderId: string;
  items: SalesOrderItemInput[];
  carrier?: string;
  profile?: Partial<ManufacturingProfile>;
  /** How long the sales order waits for a site, such as 7d. */
  timeout?: string;
}

/** One item of a manufacturing row, as a site reads it. The site repo declares the same shape. */
export interface ManufacturingItem {
  orderId: string;
  quantity: number;
  frameStyle: string;
  lensMaterial: string;
  coating: string;
  lotNumber: string;
  prescription: Prescription;
  assets: { as: AssetName; sha256: string; size: number }[];
}

/** An item ready for manufacturing, with the stored files a site downloads. */
export interface PreparedItem extends ManufacturingItem {
  files: { frame: StoredFile; prescription: StoredFile };
  confidence: number;
  reviewed: boolean;
}

/** How one item's preparation ended: ready, or stopped with the order's status. */
export type PrepareResult =
  | { prepared: true; item: PreparedItem }
  | { prepared: false; orderId: string; status: OrderStatus };

/** What a site receives when it claims the manufacturing row. The site repo declares the same shape. */
export interface SalesOrder {
  salesOrderId: string;
  profile: ManufacturingProfile;
  signalKey: string;
  items: ManufacturingItem[];
}

/** What a site reports when the sales order's bag is collated. The site repo declares the same shape. */
export interface ManufacturingOutcome {
  completed: boolean;
  site: string;
  salesOrderId?: string;
  bagKey?: string;
  units?: string[];
  notes?: string;
}

export interface SalesOrderResult {
  salesOrderId: string;
  status: OrderStatus;
  /** The items that stopped before manufacturing, with why. */
  stopped?: Array<{ orderId: string; status: OrderStatus }>;
}
