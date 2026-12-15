// Compiles against the type declarations of trailboss, the way a strict TypeScript application does.

import { Decimal, connect } from 'trailboss';
import type { Crm } from 'trailboss';
import { encodeCursor } from 'trailboss/connector';

const amount: Decimal = Decimal.parse('12.50');
const cursor: string = encodeCursor({ page: 2 });
const open: typeof connect = connect;
type Deals = Crm['deals'];

export { amount, cursor, open };
export type { Deals };
