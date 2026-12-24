import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { z } from 'zod';
import { fail, type Outcome } from '../contract/outcome.js';
import { UsageError } from '../contract/usage-error.js';
import { parseJson } from '../runtime/parse.js';
import type { Entry } from './storage.js';

type Place = Pick<Entry, 'collection' | 'id' | 'owner'>;

/** Encrypts what is stored. A value opens only in the entry it was made for. */
export interface Vault {
  seal: (place: Place, data: object) => string;
  open: <T>(entry: Entry, schema: z.ZodType<T>) => Outcome<T>;
}

const [algorithm, ivBytes, tagBytes, keyBytes] = ['aes-256-gcm', 12, 16, 32] as const;
const closed = fail('internal', 'A stored value cannot be opened. Check that its key is still among the keys.');

const boundTo = ({ collection, id, owner }: Place) => Buffer.from(JSON.stringify([collection, id, owner]));

function decrypted(key: Uint8Array, sealed: Buffer, place: Place): string | undefined {
  const [iv, tag] = [sealed.subarray(0, ivBytes), sealed.subarray(ivBytes, ivBytes + tagBytes)];
  if (tag.length < tagBytes) return undefined;
  const decipher = createDecipheriv(algorithm, key, iv, { authTagLength: tagBytes });
  decipher.setAAD(boundTo(place)).setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(sealed.subarray(ivBytes + tagBytes)), decipher.final()]).toString();
  } catch {
    return undefined;
  }
}

/** The first key encrypts, and every key decrypts, so a new key is put in front of the old one. */
export function createVault(keys: readonly Uint8Array[]): Vault {
  const [first] = keys;
  if (first === undefined || keys.some(({ length }) => length !== keyBytes)) {
    throw new UsageError(`Give at least one key. Each key is ${String(keyBytes)} random bytes.`);
  }
  return {
    seal: (place, data) => {
      const iv = randomBytes(ivBytes);
      const cipher = createCipheriv(algorithm, first, iv, { authTagLength: tagBytes }).setAAD(boundTo(place));
      const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
    },
    open: (entry, schema) => {
      const sealed = Buffer.from(entry.value, 'base64url');
      const text = keys.map((key) => decrypted(key, sealed, entry)).find((each) => each !== undefined);
      const parsed = text === undefined ? undefined : parseJson(text, schema);
      return parsed?.ok === true ? parsed : closed;
    },
  };
}
