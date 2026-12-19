import { type Failure, fail, type Outcome } from '../contract/outcome.js';
import type { Clock } from '../contract/services.js';
import { type ConnectionData, Credentials } from '../model/connection.js';
import { bounded } from './bounded.js';
import { describe, describeIssues } from './describe.js';
import { parseInput } from './parse.js';
import { openConnection, saveConnection } from './saved.js';

/**
 * Runs `work` on the newest saved value of one connection, saves what it returns, and returns that. It must never run
 * twice at the same time for one connection, in any process.
 */
export type UpdateConnection = (work: (current: string) => Promise<string>) => Promise<string>;

export interface GrantSettings {
  readonly clock: Clock;
  readonly connection: ConnectionData;
  readonly update: UpdateConnection;
  /** Absent when the connector never refreshes. */
  readonly refresh?: ((credentials: Credentials, signal: AbortSignal) => Promise<Outcome<Credentials>>) | undefined;
}

/** Keeps the credentials of one handle valid. */
export interface Grant {
  /** Credentials that are valid now. */
  current: () => Promise<Outcome<Credentials>>;
  /** Credentials that take the place of ones the CRM has just refused. */
  renew: (refused: Credentials) => Promise<Outcome<Credentials>>;
  /** Resolves when no refresh is running. */
  settled: () => Promise<void>;
}

const skewMs = 120_000;
const refreshTimeoutMs = 20_000;

const signInAgain = fail('auth_required', 'The sign-in of this connection is no longer valid. Sign in again.');
const otherAccount = fail(
  'validation_failed',
  'The saved connection now belongs to another account. Close this handle and connect again.',
);
const updateSkipped = fail('unavailable', 'The update function did not run the work it was given.');

const updateFailed = fail('unavailable', 'The update function failed, so the connection could not be saved.', {
  retryable: true,
});
const refreshTimedOut = fail('timeout', 'The CRM did not answer in time when the sign-in was renewed.', {
  retryable: true,
});
const refreshBroke = fail('internal', 'The connector failed when the sign-in was renewed.');

/** The same failure for a later call, which the operator has not heard about yet. */
function unreported({ error: { reference: _reported, ...error }, ...failure }: Failure): Failure {
  return { ...failure, error };
}

function isSame(credentials: Credentials, other: Credentials | undefined): boolean {
  return credentials.kind === 'oauth' && other?.kind === 'oauth' && credentials.accessToken === other.accessToken;
}

/** The refresh token of `old`, which stays valid when the CRM sends no new one (RFC 6749 section 6). */
function keptRefreshToken(old: Credentials, issued: Credentials): Partial<Credentials> {
  if (old.kind !== 'oauth' || issued.kind !== 'oauth' || issued.refreshToken !== undefined) return {};
  const { refreshToken, refreshTokenExpiresAt } = old;
  return {
    ...(refreshToken === undefined ? {} : { refreshToken }),
    ...(refreshTokenExpiresAt === undefined ? {} : { refreshTokenExpiresAt }),
  };
}

/** Checks what a refresh gave, and fills in what the CRM did not repeat. */
function complete(old: Credentials, issued: Credentials): Outcome<Credentials> {
  const checked = parseInput({ ...keptRefreshToken(old, issued), ...issued }, Credentials);
  if (checked.ok) return checked;
  const diagnostic = { message: describeIssues(checked.issues) };
  return { ...fail('response_invalid', 'The CRM sent new credentials that cannot be used.'), diagnostic };
}

class GrantKeeper implements Grant {
  readonly #settings: GrantSettings;
  #held: ConnectionData;
  /** Whether `#held` has credentials that the application has not saved yet. */
  #unsaved = false;
  /** Set once the grant can never work again. */
  #ended: Failure | undefined;
  #running: Promise<Outcome<Credentials>> | undefined;

  constructor(settings: GrantSettings) {
    this.#settings = settings;
    this.#held = settings.connection;
  }

  current(): Promise<Outcome<Credentials>> {
    return this.#obtain(undefined);
  }

  async renew(refused: Credentials): Promise<Outcome<Credentials>> {
    if (refused.kind === 'oauth') return this.#obtain(refused);
    this.#ended ??= signInAgain;
    return this.#ended;
  }

  async settled(): Promise<void> {
    while (this.#running !== undefined) await this.#running;
  }

  async #obtain(refused: Credentials | undefined): Promise<Outcome<Credentials>> {
    while (this.#running !== undefined) {
      const shared = await this.#running;
      if (!shared.ok || !isSame(shared.value, refused)) return shared;
    }
    if (this.#ended !== undefined) return this.#ended;
    const { credentials } = this.#held;
    if (!this.#unsaved && this.#usable(refused)) return { ok: true, value: credentials };
    this.#running = this.#synchronize(refused).finally(() => {
      this.#running = undefined;
    });
    return this.#running;
  }

  #usable(refused: Credentials | undefined): boolean {
    const { credentials } = this.#held;
    if (isSame(credentials, refused)) return false;
    if (credentials.kind !== 'oauth' || credentials.accessTokenExpiresAt === undefined) return true;
    // A token that waits to be saved has just arrived, so a short life is no reason to ask for another one.
    const neededMs = this.#unsaved ? 0 : skewMs;
    return Date.parse(credentials.accessTokenExpiresAt) - this.#settings.clock.now() > neededMs;
  }

  /** Brings the credentials held here and the ones saved by the application together, with a refresh when needed. */
  async #synchronize(refused: Credentials | undefined): Promise<Outcome<Credentials>> {
    // Set inside the update callback, which the application may also never call.
    const result: { outcome: Outcome<Credentials>; saves: boolean } = { outcome: updateSkipped, saves: false };
    try {
      await this.#settings.update(async (saved) => {
        const merged = await this.#merge(saved, refused);
        result.outcome = merged.outcome;
        result.saves = merged.next !== saved;
        return merged.next;
      });
    } catch (error) {
      return { ...updateFailed, diagnostic: { message: describe(error) } };
    }
    if (result.saves) this.#unsaved = false;
    return result.outcome;
  }

  /** The work inside `update`: decides what to save. It gives back `saved` itself when there is nothing new. */
  async #merge(
    saved: string,
    refused: Credentials | undefined,
  ): Promise<{ readonly outcome: Outcome<Credentials>; readonly next: string }> {
    const opened = openConnection(saved, this.#held.connectorId);
    if (!opened.ok) return { outcome: opened, next: saved };
    const stored = opened.value;
    if (stored.tenant.tenantId !== this.#held.tenant.tenantId) return { outcome: otherAccount, next: saved };
    const isNewer = stored.authorizationId !== this.#held.authorizationId || stored.revision >= this.#held.revision;
    if (isNewer) {
      this.#held = stored;
      this.#unsaved = false;
    }
    const outcome = this.#usable(refused) ? undefined : await this.#refresh();
    const { credentials, revision } = this.#held;
    const next = this.#unsaved ? saveConnection({ ...stored, credentials, revision }) : saved;
    return { outcome: outcome ?? { ok: true, value: credentials }, next };
  }

  /** Gets new credentials from the CRM and holds them. Returns why not when that fails. */
  async #refresh(): Promise<Failure | undefined> {
    const { credentials, revision } = this.#held;
    const answered = await this.#ask(credentials);
    const issued = answered.ok ? complete(credentials, answered.value) : answered;
    if (issued.ok) {
      this.#held = { ...this.#held, credentials: issued.value, revision: revision + 1 };
      this.#unsaved = true;
      return undefined;
    }
    if (issued.error.code === 'auth_required') this.#ended = unreported(issued);
    return issued;
  }

  async #ask(credentials: Credentials): Promise<Outcome<Credentials>> {
    const { refresh, clock } = this.#settings;
    if (refresh === undefined) return signInAgain;
    try {
      const ended = await bounded(clock, { timeoutMs: refreshTimeoutMs }, (signal) => refresh(credentials, signal));
      return ended.kind === 'done' ? ended.value : refreshTimedOut;
    } catch (error) {
      // Thrown on, it would reach the update function of the application as if its own work had failed.
      return { ...refreshBroke, diagnostic: { message: describe(error) } };
    }
  }
}

export function createGrant(settings: GrantSettings): Grant {
  return new GrantKeeper(settings);
}
