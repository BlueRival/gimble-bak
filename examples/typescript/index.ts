// Compiles against the type declarations of gimble, the way a strict TypeScript application does.

import { Decimal, connect } from '@gimble/server';
import type { Crm } from '@gimble/server';
import { encodeCursor } from '@gimble/server/connector';

const amount: Decimal = Decimal.parse('12.50');
const cursor: string = encodeCursor({ page: 2 });
const open: typeof connect = connect;
type Deals = Crm['deals'];

export { amount, cursor, open };
export type { Deals };
