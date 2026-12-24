// Whether a stage is open, won or lost, written from these sections of https://developers.freshworks.com/crm/api/:
// #deals (deal_reason_id: only "if the deal is in Lost stage")
// #list_all_deal_fields (the stages Won and Lost, both with choice_type 4; the others with 1 or 2)
// Nothing but the name tells a won stage from a lost one.
import type { Stage } from '@gimble/server';

const names = [
  ['won', /\bwon\b/i],
  ['lost', /\blost\b/i],
] as const;

/** The outcome of a stage, or undefined for one that closes a deal and is named neither won nor lost. */
export function outcomeOf(name: string, closes: boolean | undefined): Stage['outcome'] | undefined {
  if (closes === false) return 'open';
  const named = names.find(([, pattern]) => pattern.test(name))?.[0];
  return named ?? (closes === true ? undefined : 'open');
}
