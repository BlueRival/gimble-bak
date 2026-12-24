import type { CustomFieldValue, FieldDefinition, FieldType } from '../index.js';
import {
  activeKeys,
  type Context,
  decimal,
  email,
  flip,
  instant,
  localDate,
  maybe,
  phone,
  reference,
  someKeys,
  text,
  url,
  user,
} from './values.js';

type ValueOf<T extends FieldType> = Extract<CustomFieldValue, { readonly type: T }>;

/** Makes the value of a custom field from its definition, or undefined when there is nothing it may hold. */
type CustomMakers = {
  readonly [T in FieldType]: (ctx: Context, definition: FieldDefinition) => ValueOf<T> | undefined;
};

function some<T, V>(value: T | undefined, make: (value: T) => V): V | undefined {
  return value === undefined ? undefined : make(value);
}

export const customMakers: CustomMakers = {
  text: (ctx) => ({ type: 'text', value: text(ctx) }),
  textarea: (ctx) => ({ type: 'textarea', value: text(ctx) }),
  number: (ctx) => ({ type: 'number', value: decimal(ctx, 'number') }),
  percent: (ctx) => ({ type: 'percent', value: decimal(ctx, 'percent') }),
  money: (ctx) => ({ type: 'money', value: { amount: decimal(ctx, 'number') } }),
  boolean: (ctx) => ({ type: 'boolean', value: flip(ctx) }),
  date: (ctx) => ({ type: 'date', value: localDate(ctx) }),
  datetime: (ctx) => ({ type: 'datetime', value: instant(ctx) }),
  enum: (ctx, definition) => some(maybe(ctx.random, activeKeys(definition)), (value) => ({ type: 'enum', value })),
  multi_enum: (ctx, definition) => some(someKeys(ctx, definition), (value) => ({ type: 'multi_enum', value })),
  email: (ctx) => ({ type: 'email', value: email(ctx) }),
  phone: (ctx) => ({ type: 'phone', value: phone(ctx) }),
  url: (ctx) => ({ type: 'url', value: url(ctx) }),
  reference: (ctx, { referenceTo }) => some(reference(ctx, referenceTo), (value) => ({ type: 'reference', value })),
  user: (ctx) => some(user(ctx), (value) => ({ type: 'user', value })),
  unsupported: () => undefined,
};
