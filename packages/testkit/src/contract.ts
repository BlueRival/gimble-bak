import { ObjectType, type Operation } from 'gimble';
import type { Connector, ConnectorVersion, JsonObject } from 'gimble/connector';
import { checkConnector, connectorChecks, type Fault } from './connector-check.js';
import type { Fixtures, VersionFixtures } from './fixtures.js';

/** The name of one check of the contract suite. */
export type CheckName = Fault['check'] | 'fixtures';

/** The result of one check, on the version and object it ran on when it ran on one. */
export type CheckResult = {
  readonly check: CheckName;
  readonly version?: string;
  readonly objectType?: ObjectType;
} & ({ readonly passed: true } | { readonly passed: false; readonly message: string });

/** Every check the contract suite made. The connector passes when no entry has `passed: false`. */
export type ContractReport = readonly CheckResult[];

export interface ContractInput {
  readonly connector: Connector;
  /** The options the connector's `configure` takes. */
  readonly options: JsonObject;
  /** The connector's fixtures, as `loadFixtures` reads them. */
  readonly fixtures: Fixtures;
}

const handlerOf: Readonly<Record<Operation, string>> = {
  list: 'list',
  get: 'get',
  create: 'create',
  update: 'update',
  delete: 'delete',
  search: 'search',
  list_deleted: 'listDeleted',
  convert: 'convert',
};

type Failure = Omit<Fault, 'check'>;

interface ObjectFixtures {
  readonly version: string;
  readonly objectType: ObjectType;
  readonly given: VersionFixtures;
}

function objectFailures({ version, objectType, given }: ObjectFixtures, handlers: object | undefined) {
  const calls = Object.entries(given.calls[objectType] ?? {});
  if (calls.length === 0 && given.fields[objectType] === undefined) return [];
  const problems =
    handlers === undefined
      ? ['there are fixtures but no handlers.']
      : calls
          .filter(([, { operation }]) => !Object.hasOwn(handlers, handlerOf[operation]))
          .map(([name, { operation }]) => `the case "${name}" calls ${operation}, which has no handler.`);
  const prefix = `Version "${version}", ${objectType}: `;
  return problems.map((problem) => ({ version, objectType, message: `${prefix}${problem}` }));
}

/** Fixtures that no handler of the connector could be run against. */
function fixtureFailures(versions: Readonly<Record<string, ConnectorVersion>>, fixtures: Fixtures): readonly Failure[] {
  return Object.entries(fixtures).flatMap(([version, given]): readonly Failure[] => {
    const { objects } = versions[version] ?? {};
    if (objects === undefined) {
      return [{ version, message: `The fixtures have version "${version}", which the connector does not.` }];
    }
    return ObjectType.options.flatMap((objectType) =>
      objectFailures({ version, objectType, given }, objects[objectType]),
    );
  });
}

function results(check: CheckName, failures: readonly Failure[]): readonly CheckResult[] {
  if (failures.length === 0) return [{ check, passed: true }];
  return failures.map((failure) => ({ check, ...failure, passed: false }));
}

/**
 * Runs the contract suite of `connector-contract.md` section 9 on a connector and its fixtures, and reports every
 * check. It calls no test framework: the connector's test asserts that the report has no failures.
 */
export function runConnectorContract({ connector, options, fixtures }: ContractInput): Promise<ContractReport> {
  const faults = checkConnector(connector, options);
  const { versions } = connector.configure(options);
  return Promise.resolve([
    ...connectorChecks.flatMap((check) => results(check, faults.filter((fault) => fault.check === check))),
    ...results('fixtures', fixtureFailures(versions, fixtures)),
  ]);
}
