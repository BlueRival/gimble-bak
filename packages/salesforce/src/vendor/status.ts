// The shape of one task status, from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_taskstatus.htm
// (ApiName identifies the picklist value; IsClosed says whether the status closes a task, and more than one can;
// IsDefault marks the default value; SortOrder orders the picklist)
import { z } from 'zod';

/** One value of the task status picklist. */
export const TaskStatus = z.looseObject({ ApiName: z.string().min(1), IsClosed: z.boolean(), IsDefault: z.boolean() });
export type TaskStatus = z.infer<typeof TaskStatus>;
