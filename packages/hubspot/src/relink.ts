// Changing what a record links to after it is created, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide ("If an existing
// labeled association exists between two records, to replace the existing label, only include the new label in the
// request"; when one type is deleted "the records will still be associated"; "only one can be the primary company")
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/batch/ and there
// the pages create-associations-labeled (207 with `errors`), delete-associations and delete-association-labels
import type { ErrorCode, JsonValue } from '@gimble/server';
import type { CallContext, HttpRequest, Outcome } from '@gimble/server/connector';
import { associationsUrl } from './api.js';
import { classify } from './classify.js';
import { associatedWith, isType, type Link, type LinkSource, type LinkTarget, type Relation } from './links.js';
import { invalid, linksTo } from './map/record.js';
import { type Associated, type AssociationType, CreatedAssociations } from './vendor/association.js';

/** What a record must link to through one relation once an update is done. */
export interface Relink {
  /** The unified field that asks for it. */
  readonly field: string;
  readonly relation: Relation;
  /** The records, all of them. For a primary record, the one, or none. */
  readonly wanted: readonly string[];
  /** True when the relation marks one of the linked records, and the others stay linked without the mark. */
  readonly primary: boolean;
  /** True for an object some accounts do not have. When HubSpot does not let its links be read, there are none. */
  readonly optional?: true;
}

/** The changes to links an update asks for, or why they cannot be made. */
export type Relinks<U> = (changes: U, clear: readonly string[]) => Outcome<readonly Relink[]>;

/** The change of a field that holds the id of one primary record. */
export function primaryRelink(name: string, relation: Relation) {
  return (id: string | undefined, clear: readonly string[]): readonly Relink[] => {
    if (id === undefined && !clear.includes(name)) return [];
    return [{ field: name, relation, wanted: id === undefined ? [] : [id], primary: true }];
  };
}

/** The change of the links of an activity: its links to each object it can link to. */
export const activityRelinks =
  (source: LinkSource): Relinks<{ readonly links?: readonly Link[] | undefined }> =>
  ({ links }) => {
    if (links === undefined) return { ok: true, value: [] };
    const found = linksTo(links, source);
    if (!found.ok) return found;
    const { object: from, operation } = source;
    const relinkOf = (target: LinkTarget): Relink => ({
      field: 'links',
      relation: { from, to: target.object, operation, typeId: target.typeId },
      wanted: found.value.filter((link) => link.target === target).map(({ id }) => id),
      primary: false,
      ...(target.optional && { optional: true }),
    });
    return { ok: true, value: source.targets.map(relinkOf) };
  };

/** One change to the links of one record. */
interface Change {
  readonly ctx: CallContext;
  readonly id: string;
  readonly relink: Relink;
}

const noChange = { ok: true, value: undefined } as const;

const sending = ({ relink: { relation } }: Change, path: string, inputs: readonly JsonValue[]): HttpRequest => ({
  method: 'POST',
  url: `${associationsUrl(relation.from, relation.to)}/batch/${path}`,
  operation: relation.operation,
  // Each of these requests leaves the same links when it is sent twice.
  retrySafe: true,
  auth: 'grant',
  body: { kind: 'json', value: { inputs: [...inputs] } },
});

const labeled = (id: string, to: string, types: readonly Pick<AssociationType, 'category' | 'typeId'>[]) => ({
  from: { id },
  to: { id: to },
  types: types.map(({ category, typeId }) => ({ associationCategory: category, associationTypeId: typeId })),
});

const refused = 'The CRM did not link the record to every record given. Check that each of them exists.';

async function add(change: Change, inputs: readonly JsonValue[]): Promise<Outcome<void>> {
  if (inputs.length === 0) return noChange;
  const got = await change.ctx.http.json(sending(change, 'create', inputs), CreatedAssociations, classify);
  if (!got.ok) return got;
  return (got.value.value.errors ?? []).length === 0 ? noChange : invalid(change.relink.field, refused);
}

async function take(change: Change, path: string, input: JsonValue): Promise<Outcome<void>> {
  const done = await change.ctx.http.text(sending(change, path, [input]), classify);
  return done.ok ? noChange : done;
}

const defaultType = ({ typeId }: Relation) => ({ category: 'HUBSPOT_DEFINED', typeId });

/**
 * Takes the mark from a record. When it is the only one linked and nothing replaces it, HubSpot marks it again within a
 * second (seen on 2026-12-24), so then the link itself goes.
 */
function unmark(change: Change, { toObjectId }: Associated, only: boolean): Promise<Outcome<void>> {
  const { id, relink } = change;
  const { relation, wanted } = relink;
  if (only && wanted.length === 0 && relation.automatic === true)
    return take(change, 'archive', { from: { id }, to: [{ id: toObjectId }] });
  return take(change, 'labels/archive', labeled(id, toObjectId, [defaultType(relation)]));
}

/** Moves the mark of the primary record. The old one loses it first, because only one record can have it. */
async function markPrimary(change: Change, found: readonly Associated[]): Promise<Outcome<void>> {
  const { id, relink } = change;
  const [wanted] = relink.wanted;
  const mark = defaultType(relink.relation);
  const old = found.find(({ associationTypes }) => associationTypes.some(isType(relink.relation.typeId)));
  if (old?.toObjectId === wanted) return noChange;
  const taken = old === undefined ? noChange : await unmark(change, old, found.length === 1);
  if (!taken.ok) return taken;
  if (wanted === undefined) return noChange;
  const labels = found.find(({ toObjectId }) => toObjectId === wanted)?.associationTypes ?? [];
  return add(change, [labeled(id, wanted, [...labels, mark])]);
}

/** Links the record to all the records wanted and no others. It adds first, so that it is never left without links. */
async function linkOnly(change: Change, found: readonly Associated[]): Promise<Outcome<void>> {
  const { id, relink } = change;
  const existing = new Set(found.map(({ toObjectId }) => toObjectId));
  const wanted = new Set(relink.wanted);
  const missing = [...wanted].filter((to) => !existing.has(to));
  const added = await add(
    change,
    missing.map((to) => labeled(id, to, [defaultType(relink.relation)])),
  );
  if (!added.ok) return added;
  const extra = [...existing].filter((to) => !wanted.has(to)).map((to) => ({ id: to }));
  return extra.length === 0 ? noChange : take(change, 'archive', { from: { id }, to: extra });
}

/** Whether this error only says that the account does not have the object, and no link to it is wanted. */
const isAbsent = ({ optional, wanted }: Relink, code: ErrorCode) =>
  optional === true && wanted.length === 0 && code === 'permission_denied';

/**
 * Makes the links of one record the ones asked for. When it fails part way, sending the same update again finishes it.
 */
export async function relinked(ctx: CallContext, id: string, relinks: readonly Relink[]): Promise<Outcome<void>> {
  for (const relink of relinks) {
    const found = await associatedWith(ctx, relink.relation, id);
    if (!found.ok && !isAbsent(relink, found.error.code)) return found;
    const existing = found.ok ? found.value : [];
    const change = { ctx, id, relink };
    const done = await (relink.primary ? markPrimary(change, existing) : linkOnly(change, existing));
    if (!done.ok) return done;
  }
  return noChange;
}
