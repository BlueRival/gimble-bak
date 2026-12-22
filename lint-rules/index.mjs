import { injectedOnly } from './injected-only.mjs';
import { maxLineLength } from './max-line-length.mjs';
import { noRecursion } from './no-recursion.mjs';
import { noUnknown } from './no-unknown.mjs';
import { noVendorName } from './no-vendor-name.mjs';
import { packageBoundary } from './package-boundary.mjs';

export default {
  meta: { name: 'gimble' },
  rules: {
    'injected-only': injectedOnly,
    'max-line-length': maxLineLength,
    'no-recursion': noRecursion,
    'no-unknown': noUnknown,
    'no-vendor-name': noVendorName,
    'package-boundary': packageBoundary,
  },
};
