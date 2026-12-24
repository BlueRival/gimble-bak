import { z } from 'zod';
import { CustomFieldWrite } from './fields.js';
import { Decimal, Instant, LocalDate, Money, RecordStatus, RemoteId } from './primitives.js';
import { recordMeta } from './shared.js';

export const StageOutcome = z.enum(['open', 'won', 'lost']);
export type StageOutcome = z.infer<typeof StageOutcome>;

export const Stage = z
  .strictObject({
    id: RemoteId,
    name: z.string().min(1),
    /** The position in the pipeline. The first stage is 0. */
    order: z.number().int().nonnegative(),
    outcome: StageOutcome,
    /** From 0 to 100. */
    probability: Decimal.exactOptional(),
    status: RecordStatus,
  })
  .readonly();
export type Stage = z.infer<typeof Stage>;

export const Pipeline = z
  .strictObject({
    id: RemoteId,
    name: z.string().min(1),
    /** In order. */
    stages: z.array(Stage).readonly(),
    isDefault: z.boolean(),
    status: RecordStatus,
  })
  .readonly();
export type Pipeline = z.infer<typeof Pipeline>;

const dealDetails = {
  name: z.string().min(1),
  amount: Money.exactOptional(),
  /** From 0 to 100. */
  probability: Decimal.exactOptional(),
  /** The expected close date while the deal is open, and the actual one after. */
  closeDate: LocalDate.exactOptional(),
  lostReason: z.string().exactOptional(),
  companyId: RemoteId.exactOptional(),
  ownerId: RemoteId.exactOptional(),
  source: z.string().exactOptional(),
};

/** The people on the deal. The first is the primary contact. */
const contactIds = z.array(RemoteId).readonly();

export const Deal = z
  .strictObject({
    ...recordMeta,
    ...dealDetails,
    pipelineId: RemoteId,
    stageId: RemoteId,
    outcome: StageOutcome,
    closedAt: Instant.exactOptional(),
    contactIds,
    status: RecordStatus,
  })
  .readonly();
export type Deal = z.infer<typeof Deal>;

const dealWrite = z.strictObject({
  ...dealDetails,
  /** Absent on create means the default pipeline. */
  pipelineId: RemoteId.exactOptional(),
  /** Absent on create means the first open stage of the pipeline. */
  stageId: RemoteId.exactOptional(),
  contactIds: contactIds.exactOptional(),
  customFields: CustomFieldWrite.exactOptional(),
});
export const DealCreate = dealWrite.readonly();
export type DealCreate = z.infer<typeof DealCreate>;
export const DealUpdate = dealWrite.exactPartial().readonly();
export type DealUpdate = z.infer<typeof DealUpdate>;
