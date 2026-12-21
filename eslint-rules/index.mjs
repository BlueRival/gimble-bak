import { noRecursion } from './no-recursion.mjs';
import { noVendorName } from './no-vendor-name.mjs';
import { packageBoundary } from './package-boundary.mjs';

export default {
  rules: { 'no-recursion': noRecursion, 'no-vendor-name': noVendorName, 'package-boundary': packageBoundary },
};
