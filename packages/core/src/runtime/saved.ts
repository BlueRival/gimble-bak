import type { z } from 'zod';
import { fail, type Outcome } from '../contract/outcome.js';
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

function open<T extends { readonly connectorId: ConnectorId }>(
  kind: 'connection' | 'setup',
  saved: string,
  schema: z.ZodType<T>,
  connectorId: ConnectorId,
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
  return open('connection', saved, ConnectionData, connectorId);
}

export function openSetup(saved: string, connectorId: ConnectorId): Outcome<SetupData> {
  return open('setup', saved, SetupData, connectorId);
}
