import { proxyActivities } from '@temporalio/workflow';
import { conditional } from '@hotmeshio/long-tail-temporal/workflow';

import type * as activities from '../activities';
import { ASSET, CONFIDENCE_THRESHOLD, ESCALATION_TYPE, ORDER_DEFAULTS, ORDER_STATUS, ROLE, WAIT_TIMEOUT, blankKey } from '../modules/constants';
import type { PrepareResult, SalesOrderItemInput } from '../types/order';
import { reviewPrescription, type ReviewOutcome } from './prescription-review';

const { stageOrderFiles, parsePrescription, savePrescription, findLensBlank } =
  proxyActivities<typeof activities>({ startToCloseTimeout: '1 minute' });

export interface PrepareItemInput {
  salesOrderId: string;
  item: SalesOrderItemInput;
}

/** One item of a sales order, made ready for manufacturing: its files, a confirmed prescription and a lens blank. */
export async function prepareItem({ salesOrderId, item }: PrepareItemInput): Promise<PrepareResult> {
  const {
    orderId,
    quantity,
    frameStyle = ORDER_DEFAULTS.FRAME_STYLE,
    lensMaterial = ORDER_DEFAULTS.LENS_MATERIAL,
    coating = ORDER_DEFAULTS.COATING,
    prescriptionQuality,
  } = item;
  const order = { orderId, salesOrderId };

  // 1. Stage the prescription PDF and the frame print file
  const files = await stageOrderFiles({ orderId, frameStyle });

  // 2. Read the prescription; a person confirms a low-confidence read
  const parse = await parsePrescription({ orderId, quality: prescriptionQuality });
  const reviewed = parse.confidence < CONFIDENCE_THRESHOLD;
  const review: ReviewOutcome = !reviewed
    ? { confirmed: true, prescription: parse.values }
    : await reviewPrescription(order, parse, files.prescription.path);
  if (!review.confirmed) return { prepared: false, orderId, status: review.status };
  const { prescription, reviewedBy } = review;
  const saved = await savePrescription({ orderId, prescription, reviewedBy });

  // 3. Pick a lens blank; the order clerk names one when stock has none
  const lotNumber = await pickLensBlank(order, lensMaterial, coating);
  if (!lotNumber) return { prepared: false, orderId, status: ORDER_STATUS.HELD };

  return {
    prepared: true,
    item: {
      orderId, quantity, frameStyle, lensMaterial, coating, lotNumber, prescription,
      assets: [
        { as: ASSET.FRAME, sha256: files.frame.sha256, size: files.frame.size },
        { as: ASSET.PRESCRIPTION, sha256: saved.sha256, size: saved.size },
      ],
      files: { frame: files.frame, prescription: saved },
      confidence: parse.confidence,
      reviewed,
    },
  };
}

async function pickLensBlank(order: { orderId: string; salesOrderId: string }, lensMaterial: string, coating: string): Promise<string | undefined> {
  const { orderId } = order;
  const blank = await findLensBlank({ orderId, lensMaterial, coating });
  if (blank) return blank.lotNumber;

  const answer = await conditional<{ lotNumber: string; note?: string }>(blankKey(orderId), {
    role: ROLE.ORDER_CLERK,
    type: ESCALATION_TYPE.MISSING_BLANK,
    description: `${orderId} needs a ${lensMaterial} blank`,
    metadata: { ...order, lensMaterial },
    timeout: WAIT_TIMEOUT.ORDER_DESK,
  });
  return answer ? answer.lotNumber : undefined;
}
