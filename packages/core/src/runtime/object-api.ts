import type { Outcome } from '../contract/outcome.js';
import type { Operation } from '../model/operations.js';
import type { ObjectApi } from './api.js';
import { type Handle, type Plan, runCall } from './call.js';
import { endlessList } from './facts.js';
import { walkPages } from './pages.js';
import {
  type ObjectSpec,
  planCreate,
  planDelete,
  planDeleted,
  planGet,
  planList,
  planSearch,
  planUpdate,
  type WriteInput,
} from './plans.js';
import type { Row } from './records.js';
import { finishFailure } from './report.js';
import type { Session } from './session.js';

/** The operations of one object type on one connection. */
export function createObjectApi<R extends Row, C extends WriteInput, U extends WriteInput>(
  handle: Handle,
  spec: ObjectSpec<R, C, U>,
): ObjectApi<R, object, object> {
  const { objectType, handler } = spec;
  const run = <T>(operation: Operation, prepare: (session: Session) => Outcome<Plan<T>>) =>
    runCall(handle, { objectType, operation, handler }, prepare);
  const list = (query: object) => run('list', (session) => planList(session, spec, query));
  return {
    list: (query = {}) => list(query),
    all: (query = {}) =>
      walkPages(
        (cursor) => list(cursor === undefined ? query : { ...query, cursor }),
        () => finishFailure({ env: handle.env, origin: handle.origin, operation: `${objectType}.list` }, endlessList),
      ),
    get: (id, options = {}) => run('get', (session) => planGet(session, spec, { id, options })),
    create: (input) => run('create', (session) => planCreate(session, spec, input)),
    update: (id, changes, options = {}) =>
      run('update', (session) => planUpdate(session, spec, { id, changes, options })),
    delete: (id, options = {}) => run('delete', (session) => planDelete(session, spec, { id, options })),
    search: (query) => run('search', (session) => planSearch(session, spec, query)),
    listDeleted: (query) => run('list_deleted', (session) => planDeleted(session, spec, query)),
  };
}
