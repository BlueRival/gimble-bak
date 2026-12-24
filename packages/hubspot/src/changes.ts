// Changes, through the webhooks of the operator's HubSpot app. Written from:
// https://developers.hubspot.com/docs/api-reference/latest/webhooks/guide (webhooks are "configured on the app level,
// not for individual accounts", so there is nothing to start for one account)
// https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/request-validation (version 3
// of the signature: method, address, body and time, HMAC SHA-256 with the client secret, base64; refused after 5
// minutes; the characters to decode in the address)
import { createHmac } from 'node:crypto';
import type { ChangeKind } from '@gimble/server';
import { type AppChanges, fail, type IncomingRequest, parseJson, sameSecret } from '@gimble/server/connector';
import { z } from 'zod';
import { changesOf } from './map/event.js';
import type { Options } from './options.js';
import { VendorEvent } from './vendor/event.js';

const maxAgeMs = 5 * 60 * 1000;
/** : / ? @ ! $ ' ( ) * , ; */
const decoded = /%(?:3A|2F|3F|40|21|24|27|28|29|2A|2C|3B)/gi;

const unproven = fail('permission_denied', 'This request does not prove that it came from the CRM.');
const unreadable = fail('response_invalid', 'The body of this request is not one the CRM sends.');

function isProven({ method, url, headers, body }: IncomingRequest, clientSecret: string, now: number): boolean {
  const { 'x-hubspot-request-timestamp': time = '', 'x-hubspot-signature-v3': given = '' } = headers;
  const age = now - Number(time);
  // Also false for a time that is not a number.
  if (time === '' || !(age <= maxAgeMs)) return false;
  const address = url.replace(decoded, decodeURIComponent);
  const signature = createHmac('sha256', clientSecret).update(`${method}${address}${body}${time}`).digest('base64');
  return sameSecret(given, signature);
}

const kinds: readonly ChangeKind[] = ['created', 'updated', 'deleted', 'restored', 'merged'];
const Events = z.array(VendorEvent);

/** The changes for the options: none without the client secret, which is the proof of every request. */
export function changesFor({ clientSecret }: Options): { readonly changes?: AppChanges } {
  if (clientSecret === undefined) return {};
  return {
    changes: {
      proof: 'app',
      supports: {
        company: kinds,
        contact: kinds,
        lead: kinds,
        deal: kinds,
        task: kinds,
        call: kinds,
        meeting: kinds,
        note: kinds,
        email: kinds,
      },
      read: (request, { now }) => {
        if (!isProven(request, clientSecret, now)) return unproven;
        const events = parseJson(request.body, Events);
        return events.ok ? { ok: true, value: events.value.flatMap(changesOf) } : unreadable;
      },
    },
  };
}
