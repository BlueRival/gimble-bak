import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { fail } from '../../../src/contract/outcome.js';
import type { DiagnosticEvent, LogFields, Logger } from '../../../src/contract/services.js';
import { createEnvironment } from '../../../src/runtime/environment.js';
import { badOutput, received, reported } from '../../../src/runtime/output.js';
import { fakeClock } from '../../support/fake-clock.js';

function setUp() {
  const logged: { level: string; event: string; fields: LogFields }[] = [];
  const events: DiagnosticEvent[] = [];
  const level = (name: string) => (event: string, fields: LogFields) => {
    logged.push({ level: name, event, fields });
  };
  const logger: Logger = {
    debug: level('debug'),
    info: level('info'),
    warn: level('warn'),
    error: level('error'),
  };
  const hooks = { onDiagnostic: (event: DiagnosticEvent) => void events.push(event) };
  const env = {
    ...createEnvironment({ clock: fakeClock(), logger, hooks }),
    random: { id: () => 'reference-1', fraction: () => 0.5 },
  };
  const origin = { connectorId: 'acme-crm', version: 'v2' };
  return { logged, events, site: { env, origin, operation: 'deal.get' } };
}

const Item = z.strictObject({ id: z.string().min(1) });

describe('what a connector returns', () => {
  it('passes a good value on, as a copy without undefined properties', async () => {
    const { site } = setUp();
    const value = { id: 'd-1', name: undefined };
    const result = await received(site, Item, { ok: true, value });
    expect(result).toStrictEqual({ ok: true, value: { id: 'd-1' } });
  });

  it('reports a failure once, and keeps the words of the vendor from the application', async () => {
    const { site, events } = setUp();
    const failure = { ...fail('rejected', 'No.'), diagnostic: { code: 'E1', message: 'Pat is locked' } };
    const first = await received(site, Item, failure);
    expect(first).toEqual({ ok: false, error: { ...fail('rejected', 'No.').error, reference: 'reference-1' } });
    if (!first.ok) await reported(site, first);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ version: 'v2', vendorCode: 'E1', vendorMessage: 'Pat is locked' });
  });

  it('refuses a value that does not match, and logs where without its content', async () => {
    const { site, logged, events } = setUp();
    const value = { id: '', 'pat@example.com': 1 };
    const result = await received(site, Item, { ok: true, value });
    expect(result).toMatchObject({ ok: false, error: { code: 'response_invalid', reference: 'reference-1' } });
    expect(result).not.toHaveProperty('error.issues');
    expect(logged[0]).toEqual({
      level: 'error',
      event: 'output_invalid',
      fields: { connectorId: 'acme-crm', version: 'v2', operation: 'deal.get', paths: 'id, ' },
    });
    expect(events[0]?.vendorMessage).toContain('id: ');
  });

  it('logs at most 20 paths', async () => {
    const { site, logged } = setUp();
    const issues = Array.from({ length: 30 }, (_, index) => ({ path: `items.${index}`, message: 'wrong' }));
    await badOutput(site, issues);
    expect(String(logged[0]?.fields['paths']).split(', ')).toHaveLength(20);
  });
});
