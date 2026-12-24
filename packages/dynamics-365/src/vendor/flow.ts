// The shapes of business process flows, from:
// reference/entities/workflow and processstage
// https://learn.microsoft.com/en-us/power-automate/developer/business-process-flows-code
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { z } from 'zod';
import { Id } from './record.js';

export const Flow = z.looseObject({
  workflowid: Id,
  name: z.string().min(1),
  /** The logical name of the table that holds the records in this flow. */
  uniquename: z.string().nullish(),
  /** 1 when the flow is in use. */
  statecode: z.number().int(),
  /** The flow with the lowest one is the default. */
  processorder: z.number().int().nullish(),
  primaryentity: z.string(),
});
export type Flow = z.infer<typeof Flow>;

export const FlowStage = z.looseObject({
  processstageid: Id,
  stagename: z.string().min(1),
  stagecategory: z.number().int().nullish(),
  _processid_value: z.string(),
});
export type FlowStage = z.infer<typeof FlowStage>;

/** The table of a flow: its name, the name of its set and its primary key. */
export const FlowTable = z.looseObject({
  LogicalName: z.string(),
  EntitySetName: z.string().min(1),
  PrimaryIdAttribute: z.string().min(1),
});

/** Where one record is in a flow. */
export const Instance = z.looseObject({
  _activestageid_value: z.string().nullish(),
  traversedpath: z.string().nullish(),
  statecode: z.number().int().nullish(),
  modifiedon: z.string().nullish(),
});
export type Instance = z.infer<typeof Instance>;
