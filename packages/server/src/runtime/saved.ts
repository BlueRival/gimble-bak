import type { z } from 'zod';
import { fail, type Outcome } from '../contract/outcome.js';
import { WatchData } from '../model/changes.js';
import { ConnectionData } from '../model/connection.js';
import { type ConnectorId, SavedConnection, SavedSetup } from '../model/primitives.js';
import { SetupData } from '../model/setup.js';
import { decodeOpaque, encodeOpaque } from './parse.js';

export function saveConnection(data: ConnectionData): SavedConnection {
  return SavedConnection.parse(encodeOpaque(data));
}

export function saveSetup(data: SetupData): SavedSetup {
  return SavedSetup.parse(encodeOpaque(data));
}

/** What a saved value holds, and what it is called in a message. */
interface Kind<T> {
  readonly name: string;
  readonly schema: z.ZodType<T>;
}

const connection: Kind<ConnectionData> = { name: 'connection', schema: ConnectionData };
const setup: Kind<SetupData> = { name: 'setup', schema: SetupData };
const watch: Kind<WatchData> = { name: 'watch', schema: WatchData };

function open<T extends { readonly connectorId: ConnectorId }>(
  saved: string,
  connectorId: ConnectorId,
  { name: kind, schema }: Kind<T>,
): Outcome<T> {
  const opened = decodeOpaque(saved, schema);
  if (!opened.ok) {
    return fail('validation_failed', `This is not a saved ${kind}. It may have been cut short or changed.`);
  }
  if (opened.value.connectorId !== connectorId) {
    return fail('validation_failed', `This saved ${kind} belongs to another target.`);
  }
  return opened;
}

export function openConnection(saved: string, connectorId: ConnectorId): Outcome<ConnectionData> {
  return open(saved, connectorId, connection);
}

export function openSetup(saved: string, connectorId: ConnectorId): Outcome<SetupData> {
  return open(saved, connectorId, setup);
}

export function openWatch(saved: string, connectorId: ConnectorId): Outcome<WatchData> {
  return open(saved, connectorId, watch);
}
