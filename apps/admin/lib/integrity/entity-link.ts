export interface EntityLinkInfo {
  readonly href: string | null;
  readonly label: string;
  readonly shortLabel: string;
}

/**
 * Authoritatively resolves entity type and ID to the canonical admin route
 * and display label for operator cross-domain investigations.
 */
export function resolveEntityLink(
  entityType: string | null,
  entityId: string | null,
  options?: {
    readonly code?: string;
    readonly canViewCosting?: boolean;
  },
): EntityLinkInfo | null {
  if (!entityType && !entityId) return null;

  const idSlice = entityId ? `${entityId.slice(0, 8)}…` : '';

  // Special case: UNCOSTED_INVENTORY points to stock valuation evidence
  if (['UNCOSTED_INVENTORY', 'HISTORICAL_COST_PENDING'].includes(options?.code ?? '') && entityId) {
    if (options?.canViewCosting !== false) {
      return {
        href: `/costing/needs-valuation/${entityId}`,
        label: `Review Stock Valuation Evidence (${idSlice})`,
        shortLabel: `Stock Valuation ${idSlice}`,
      };
    }
    return {
      href: `/inventory`,
      label: `Inventory Stock Position (${idSlice})`,
      shortLabel: `Stock ${idSlice}`,
    };
  }

  const normalized = (entityType ?? '').toLowerCase().trim();

  switch (normalized) {
    case 'orders.order':
      return {
        href: entityId ? `/orders?order=${entityId}` : '/orders',
        label: entityId ? `Order ${idSlice}` : 'Orders Workspace',
        shortLabel: entityId ? `Order ${idSlice}` : 'Orders',
      };
    case 'orders.order_line':
      return {
        href: '/orders',
        label: entityId ? `Order Line ${idSlice}` : 'Order Line',
        shortLabel: entityId ? `Line ${idSlice}` : 'Order Line',
      };
    case 'customers.customer':
      return {
        href: entityId ? `/customers?customer=${entityId}` : '/customers',
        label: entityId ? `Customer ${idSlice}` : 'Customer Profile',
        shortLabel: entityId ? `Customer ${idSlice}` : 'Customer',
      };
    case 'customers.identity_link':
      return {
        href: '/customers',
        label: entityId ? `Identity Link ${idSlice}` : 'Identity Link',
        shortLabel: entityId ? `Link ${idSlice}` : 'Identity Link',
      };
    case 'catalog.product':
      return {
        href: entityId ? `/products/${encodeURIComponent(entityId)}` : '/products',
        label: entityId ? `Product ${idSlice}` : 'Product in Catalog',
        shortLabel: entityId ? `Product ${idSlice}` : 'Product',
      };
    case 'delivery.delivery':
      return {
        href: entityId ? `/deliveries?delivery=${entityId}` : '/deliveries',
        label: entityId ? `Delivery ${idSlice}` : 'Delivery Shipment',
        shortLabel: entityId ? `Delivery ${idSlice}` : 'Delivery',
      };
    case 'reviews.review':
      return {
        href: entityId ? `/reviews?review=${entityId}` : '/reviews',
        label: entityId ? `Review ${idSlice}` : 'Review in Moderation',
        shortLabel: entityId ? `Review ${idSlice}` : 'Review',
      };
    case 'assets.asset':
      return {
        href: '/assets',
        label: entityId ? `Fixed Asset ${idSlice}` : 'Fixed Assets',
        shortLabel: entityId ? `Asset ${idSlice}` : 'Asset',
      };
    case 'media.asset':
      return {
        href: '/media',
        label: entityId ? `Media Asset ${idSlice}` : 'Media Assets',
        shortLabel: entityId ? `Media ${idSlice}` : 'Media',
      };
    case 'supply.record':
      return {
        href: '/supply',
        label: entityId ? `Supply Record ${idSlice}` : 'Supply & Procurement',
        shortLabel: entityId ? `Supply ${idSlice}` : 'Supply',
      };
    case 'inventory.record':
      return {
        href: '/inventory',
        label: entityId ? `Inventory Record ${idSlice}` : 'Inventory Workspace',
        shortLabel: entityId ? `Inventory ${idSlice}` : 'Inventory',
      };
    case 'costing.record':
      return {
        href: entityId ? `/costing/needs-valuation/${entityId}` : '/costing',
        label: entityId ? `Costing Position ${idSlice}` : 'Costing Ledger',
        shortLabel: entityId ? `Costing ${idSlice}` : 'Costing',
      };
    case 'finance.bank_statement':
      return {
        href: '/finance/accounts',
        label: 'Bank statement reconciliation',
        shortLabel: 'Bank statement',
      };
    case 'accounting.journal':
      return {
        href: '/finance/accounting',
        label: 'General ledger journals',
        shortLabel: 'Journal',
      };
    case 'finance.record':
      return {
        href: '/finance',
        label: entityId ? `Finance Record ${idSlice}` : 'Finance Workspace',
        shortLabel: entityId ? `Finance ${idSlice}` : 'Finance',
      };
    case 'payments.record':
      return {
        href: '/payments',
        label: entityId ? `Payment Record ${idSlice}` : 'Payments Workspace',
        shortLabel: entityId ? `Payment ${idSlice}` : 'Payments',
      };
    case 'notifications.record':
      return {
        href: '/notifications',
        label: entityId ? `Notification Record ${idSlice}` : 'Notifications Center',
        shortLabel: entityId ? `Notice ${idSlice}` : 'Notification',
      };
    default:
      if (entityId) {
        return {
          href: null,
          label: `${entityType ?? 'Entity'}: ${idSlice}`,
          shortLabel: idSlice,
        };
      }
      return null;
  }
}
