// The shapes of record answers, from these sections of https://developers.freshworks.com/crm/api/:
// #contacts (a record is under its own name, with related records inside it or beside it)
// #list_all_contacts (contacts, meta.total) and #list_all_accounts (meta.total_pages)
// #lookup_search (the records are two levels deep: contacts.contacts)
import { RemoteId } from '@gimble/server';
import { z } from 'zod';

/** A record id: a whole number, which some answers give as text. */
export const numeric = /^\d{1,16}$/;
export const Id = z
  .union([z.number().int().nonnegative(), z.string().regex(numeric)])
  .transform(String)
  .pipe(RemoteId);

/** One record: its id, and every field by name. */
export const Row = z.object({ id: Id }).catchall(z.json());
export type Row = z.infer<typeof Row>;

const Json = z.record(z.string(), z.json());
export type Body = z.infer<typeof Json>;

/** The answer with one record under `name`, and the whole body for what is beside it. */
export const oneOf = (name: string) =>
  Json.transform((body) => ({ row: body[name] ?? null, body })).pipe(z.object({ row: Row, body: Json }));

const Meta = z.looseObject({ total: z.number().nullish(), total_pages: z.number().nullish() });
export type Meta = z.infer<typeof Meta>;

/** The answer with one page of records under `name`. */
export const pageOf = (name: string) =>
  Json.transform((body, ctx) => {
    const rows = z.array(Row).safeParse(body[name]);
    const meta = Meta.safeParse(body['meta'] ?? {});
    if (rows.success && meta.success) return { rows: rows.data, meta: meta.data, body };
    ctx.addIssue(`The answer has no page of ${name}.`);
    return z.NEVER;
  });

/** The records a lookup found under `name`. Nothing found may leave a level out. */
export const foundIn = (name: string) =>
  z
    .record(z.string(), z.record(z.string(), z.json()).nullish())
    .transform((body) => body[name]?.[name] ?? [])
    .pipe(z.array(Row));

export const Views = z.looseObject({ filters: z.array(z.looseObject({ id: Id, name: z.string() })) });
