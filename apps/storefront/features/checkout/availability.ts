import { checkoutPlacementMethods } from './placement-labels';

export function availableCheckoutMethods(methods: unknown) {
  return Array.isArray(methods)
    ? checkoutPlacementMethods.filter((method) => methods.includes(method))
    : [];
}
