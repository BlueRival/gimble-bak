// Requests and answers, written from this section of https://developers.freshworks.com/crm/api/:
// #introduction (JSON; a record goes under its own name in the body)
import type { JsonObject } from '@gimble/server';
import { type FieldsContext, fail, type HttpRequest, type Outcome } from '@gimble/server/connector';
import type { z } from 'zod';
import { urlOf } from './api.js';
import { classify, messages } from './classify.js';

export const request = (ctx: FieldsContext, operation: string, path: string): HttpRequest => ({
  method: 'GET',
  url: urlOf(ctx.credentials, path),
  operation,
  retrySafe: true,
  auth: 'grant',
});

/** The same request with a body. Only a request that makes a record is not safe to send again. */
export const sending = (target: HttpRequest, method: 'POST' | 'PUT', value: JsonObject): HttpRequest => ({
  ...target,
  method,
  retrySafe: method === 'PUT',
  body: { kind: 'json', value },
});

/** The answer to a request, in the shape of `schema`. */
export async function answerOf<T>(ctx: FieldsContext, sent: HttpRequest, schema: z.ZodType<T>): Promise<Outcome<T>> {
  const got = await ctx.http.json(sent, schema, classify);
  return got.ok ? { ok: true, value: got.value.value } : got;
}

export const notFound = () => fail('not_found', messages.missing);
