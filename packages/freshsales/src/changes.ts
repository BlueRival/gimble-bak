// Changes, through workflows that call a webhook. No API makes a workflow, so a person does. Written from these pages
// under https://crmsupport.freshworks.com/support/solutions/articles/
// 50000002143-how-to-configure-a-workflow- (where workflows are; the modules; the triggers "When the record is created"
// and "When the record is created or updated", and none for a delete; an update counts when it changes a field in the
// conditions)
// 50000002418-how-to-use-workflows-with-webhooks- (request type, callback URL, custom header "Name: value", encoding,
// advanced content, the placeholders of the ids)
import type { ObjectType, WatchStep } from '@gimble/server';
import { fail, parseJson, sameSecret, type StartInput, type WatchChanges } from '@gimble/server/connector';
import { z } from 'zod';

const header = 'X-Gimble-Secret';

/** The objects whose id has a documented placeholder: the module of the workflow, and the placeholder. */
const modules = [
  { objectType: 'company', module: 'Accounts', id: '{{sales_account.id}}' },
  { objectType: 'contact', module: 'Contacts', id: '{{contact.id}}' },
  { objectType: 'deal', module: 'Deals', id: '{{deal.id}}' },
] as const satisfies readonly { readonly objectType: ObjectType; readonly module: string; readonly id: string }[];

const triggers = [
  { change: 'created', trigger: 'When the record is created', more: '' },
  {
    change: 'updated',
    trigger: 'When the record is created or updated',
    more: ' Add a condition "is changed" for each field to watch, and match any of them.',
  },
] as const;

/** The content of a webhook, which the steps ask the user to enter. */
const Sent = z.strictObject({
  object: z.enum(['company', 'contact', 'deal']),
  change: z.enum(['created', 'updated']),
  id: z.string().regex(/^\d+$/),
});

function stepsFor({ address, secret, objectTypes }: StartInput): readonly WatchStep[] {
  const wanted = modules.filter(({ objectType }) => objectTypes.includes(objectType));
  return wanted.flatMap(({ objectType, module, id }) =>
    triggers.map(({ change, trigger, more }) => ({
      text:
        `Under Admin Settings, Teams & Territories, Workflows, create a workflow for ${module} that runs recurrently ` +
        `for the same record.${more} Add the action "Trigger webhook" with the request type POST, the encoding JSON ` +
        'and advanced content, then turn the workflow on.',
      values: [
        { label: 'Trigger', value: trigger },
        { label: 'Callback URL', value: address },
        { label: 'Custom header', value: `${header}: ${secret}` },
        { label: 'Content', value: JSON.stringify({ object: objectType, change, id } satisfies z.infer<typeof Sent>) },
      ],
    })),
  );
}

const unproven = fail('permission_denied', 'This request does not prove that it came from the CRM.');
const unreadable = fail('response_invalid', 'The body of this request is not the content that the steps give.');

const read: WatchChanges['read'] = ({ headers, body }, { secret }) => {
  if (!sameSecret(headers[header.toLowerCase()] ?? '', secret)) return unproven;
  const sent = parseJson(body, Sent);
  if (!sent.ok) return unreadable;
  const { object: objectType, change, id } = sent.value;
  return { ok: true, value: [{ objectType, change, id }] };
};

export const changes: WatchChanges = {
  proof: 'watch',
  supports: Object.fromEntries(modules.map(({ objectType }) => [objectType, triggers.map(({ change }) => change)])),
  start: (_ctx, input) => Promise.resolve({ ok: true, value: { attributes: {}, steps: stepsFor(input) } }),
  // Only a person can remove the workflows. Their requests are refused once the application forgets the watch.
  stop: () => Promise.resolve({ ok: true, value: undefined }),
  read,
};
