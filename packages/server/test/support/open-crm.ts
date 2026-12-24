import type { ChangesHandler } from '../../src/contract/changes.js';
import type {
  ConnectorAuth,
  ConnectorManifest,
  ConnectorVersion,
  ObjectHandlers,
} from '../../src/contract/connector.js';
import type { ConnectionData } from '../../src/model/connection.js';
import { connect, type ConnectInput } from '../../src/runtime/connect.js';
import { saveConnection } from '../../src/runtime/saved.js';
import { oauthConnection } from '../samples/connections.js';
import { definition } from '../samples/fields.js';
import { features } from '../samples/features.js';
import { fakeClock } from '@gimble/server/testkit';
import { mockConnector, mockVersion } from './mock-connector.js';
import { json, mockFetch } from '@gimble/server/testkit';
import { mockStore } from './mock-store.js';

interface Parts extends Partial<ConnectInput> {
  readonly objects?: ObjectHandlers;
  readonly version?: Partial<ConnectorVersion>;
  readonly versions?: Readonly<Record<string, ConnectorVersion>>;
  readonly auth?: Partial<ConnectorAuth>;
  readonly changes?: ChangesHandler;
  readonly manifest?: Partial<ConnectorManifest>;
  readonly data?: ConnectionData;
  readonly answer?: Parameters<typeof mockFetch>[0];
}

/** A connector whose deals have the custom field `tier`, and all that `connect` needs to open a connection to it. */
export function connectInput(parts: Parts = {}) {
  const { objects = {}, version, versions, auth, changes, ...others } = parts;
  const { manifest = {}, data = oauthConnection(), answer, ...rest } = others;
  const clock = fakeClock();
  const web = mockFetch(answer ?? (() => json(200, {})));
  const store = mockStore(saveConnection(data));
  const supported = Object.fromEntries(Object.keys(objects).map((objectType) => [objectType, features()]));
  const own = mockVersion({
    objects,
    features: supported,
    fields: {
      list: async (_ctx, objectType) => ({ ok: true, value: { items: objectType === 'deal' ? [definition()] : [] } }),
      settings: async () => ({ ok: true, value: {} }),
    },
    ...version,
  });
  const plain = mockConnector();
  const connector = mockConnector({
    manifest,
    versions: versions ?? { v2: own },
    auth: { ...plain.configure({}).auth, ...auth },
    ...(changes && { changes }),
  });
  const input: ConnectInput = {
    connector,
    options: {},
    clock,
    fetch: web.fetch,
    connection: store.saved(),
    update: store.update,
    ...rest,
  };
  return { clock, web, store, input };
}

/** Opens a connection that is expected to open. */
export async function openCrm(parts: Parts = {}) {
  const made = connectInput(parts);
  const opened = await connect(made.input);
  if (!opened.ok) throw new Error(opened.error.message);
  return { ...made, crm: opened.value };
}
