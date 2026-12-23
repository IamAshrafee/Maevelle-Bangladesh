import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import type {
  ChangeCheckoutOrderPauseDto,
  CheckoutAreaDiagnosticDto,
  CheckoutMethodDiagnosticDto,
  CheckoutOrderControlDto,
  CheckoutPlacementMethod,
  CheckoutReadinessDiagnosticsDto,
} from '@maevelle/contracts';
import type { RuntimeConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import {
  changeCheckoutOrderPause,
  checkoutPaymentConfiguration,
  enableHomeDeliveryMethod,
  readCheckoutReadinessSnapshot,
} from '@maevelle/database/checkout';
import { listPaymentMethods } from '@maevelle/database/payments';
import { findActiveAdminContext, isOperationalControlEnabled } from '@maevelle/database/platform';
import type { createAuth } from '../auth/auth.js';
import { checkoutCommerce } from './checkout-commerce.js';

const route = '/admin/settings/checkout';
const organizationHeader = Type.Object({
  'x-organization-id': Type.String({ format: 'uuid' }),
});

function forbidden(reply: FastifyReply) {
  return reply
    .code(403)
    .send({ error: { code: 'FORBIDDEN', message: 'An organization Owner is required.' } });
}

function inspectPolicyStatus(
  config: RuntimeConfig,
  organizationId: string,
): {
  status: CheckoutReadinessDiagnosticsDto['policy']['status'];
  version?: string;
  expiresAt?: string;
  configuredMethods: CheckoutPlacementMethod[];
  deliveryRules: readonly { id: string; revision: string; methods: readonly CheckoutPlacementMethod[] }[];
  codApprovalReference?: string;
  bKash?: {
    approvalReference: string;
    destinationId: string;
    destinationRevision: string;
    operatingPolicyId: string;
  };
  nagad?: {
    approvalReference: string;
    destinationId: string;
    destinationRevision: string;
    operatingPolicyId: string;
  };
} {
  if (!config.checkoutPurchasePolicy) {
    return { status: 'MISSING', configuredMethods: [], deliveryRules: [] };
  }
  let parsed: Record<string, unknown>;
  try {
    const raw: unknown = JSON.parse(config.checkoutPurchasePolicy);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { status: 'INVALID_JSON', configuredMethods: [], deliveryRules: [] };
    }
    parsed = raw as Record<string, unknown>;
  } catch {
    return { status: 'INVALID_JSON', configuredMethods: [], deliveryRules: [] };
  }

  const version = typeof parsed.version === 'string' ? parsed.version : undefined;
  const expiresAt = typeof parsed.expiresAt === 'string' ? parsed.expiresAt : undefined;
  const effectiveFrom = typeof parsed.effectiveFrom === 'string' ? parsed.effectiveFrom : undefined;
  const orgId = typeof parsed.organizationId === 'string' ? parsed.organizationId : undefined;
  const code =
    typeof parsed.storefrontOrganizationCode === 'string'
      ? parsed.storefrontOrganizationCode
      : undefined;
  const deliveryRules = Array.isArray(parsed.deliveryRules)
    ? (parsed.deliveryRules as {
        id: string;
        revision: string;
        methods: CheckoutPlacementMethod[];
      }[])
    : [];
  const configuredMethods: CheckoutPlacementMethod[] = [];
  if (typeof parsed.codApprovalReference === 'string' && parsed.codApprovalReference)
    configuredMethods.push('COD');
  if (parsed.bKash && typeof parsed.bKash === 'object') configuredMethods.push('BKASH_MANUAL');
  if (parsed.nagad && typeof parsed.nagad === 'object') configuredMethods.push('NAGAD_MANUAL');

  const meta = {
    ...(version ? { version } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    configuredMethods,
    deliveryRules,
    ...(typeof parsed.codApprovalReference === 'string'
      ? { codApprovalReference: parsed.codApprovalReference }
      : {}),
    ...(parsed.bKash && typeof parsed.bKash === 'object'
      ? {
          bKash: parsed.bKash as {
            approvalReference: string;
            destinationId: string;
            destinationRevision: string;
            operatingPolicyId: string;
          },
        }
      : {}),
    ...(parsed.nagad && typeof parsed.nagad === 'object'
      ? {
          nagad: parsed.nagad as {
            approvalReference: string;
            destinationId: string;
            destinationRevision: string;
            operatingPolicyId: string;
          },
        }
      : {}),
  };

  if (!code || code !== config.storefrontOrganizationCode) {
    return { status: 'CODE_MISMATCH', ...meta };
  }
  if (!orgId || orgId !== organizationId) {
    return { status: 'ORG_MISMATCH', ...meta };
  }
  if (!effectiveFrom || !expiresAt) {
    return { status: 'INVALID_SCHEMA', ...meta };
  }
  const now = Date.now();
  const starts = Date.parse(effectiveFrom);
  const ends = Date.parse(expiresAt);
  if (Number.isNaN(starts) || Number.isNaN(ends) || starts >= ends) {
    return { status: 'INVALID_SCHEMA', ...meta };
  }
  if (now < starts) return { status: 'NOT_YET_EFFECTIVE', ...meta };
  if (now >= ends) return { status: 'EXPIRED', ...meta };
  const hasMatchedMethod = configuredMethods.some((m) =>
    deliveryRules.some((r) => Array.isArray(r.methods) && r.methods.includes(m)),
  );
  if (!hasMatchedMethod) return { status: 'NO_METHODS', ...meta };
  return { status: 'ACTIVE', ...meta };
}

export function registerCheckoutSettingsRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  auth: ReturnType<typeof createAuth>,
  config: RuntimeConfig,
) {
  const commerce = checkoutCommerce(config);
  async function releaseStatus(
    organizationId: string,
  ): Promise<CheckoutOrderControlDto['releaseStatus']> {
    const methods = await commerce.readyMethods?.(database.db, organizationId);
    return methods?.length ? 'READY' : 'BLOCKED';
  }
  async function owner(request: FastifyRequest, capability: string) {
    const session = await auth.api.getSession({
      headers: new Headers(
        Object.entries(request.headers).flatMap(([key, value]) =>
          typeof value === 'string' ? [[key, value]] : [],
        ),
      ),
    });
    if (!session?.user?.id || !session.session?.id) return undefined;
    const organizationId = request.headers['x-organization-id'];
    if (typeof organizationId !== 'string') return undefined;
    const active = await findActiveAdminContext(database.db, session.user.id, {
      organizationId,
      requiredCapability: capability,
    });
    if (active?.membershipType === 'OWNER') return { ...active, actorId: session.user.id };
  }

  app.get(route, { schema: { headers: organizationHeader } }, async (request, reply) => {
    const active = await owner(request, 'settings.view');
    if (!active) return forbidden(reply);
    const data: CheckoutOrderControlDto = {
      paused: !(await isOperationalControlEnabled(
        database.db,
        active.organizationId,
        'checkout_enabled',
      )),
      releaseStatus: await releaseStatus(active.organizationId),
    };
    return { data };
  });

  app.get(
    `${route}/diagnostics`,
    { schema: { headers: organizationHeader } },
    async (request, reply) => {
      const active = await owner(request, 'settings.view');
      if (!active) return forbidden(reply);
      const { organizationId } = active;
      const [paused, readyMethods, policyInfo, snapshot, paymentRows] = await Promise.all([
        isOperationalControlEnabled(database.db, organizationId, 'checkout_enabled').then(
          (enabled) => !enabled,
        ),
        commerce.readyMethods?.(database.db, organizationId) ?? Promise.resolve([]),
        Promise.resolve(inspectPolicyStatus(config, organizationId)),
        readCheckoutReadinessSnapshot(database.db, organizationId),
        listPaymentMethods(database.db, organizationId),
      ]);

      const { homeDeliveryStatus } = snapshot;

      const areas: CheckoutAreaDiagnosticDto[] = [];
      for (const entry of snapshot.areas) {
        const top = entry.rule;
        if (!top) {
          areas.push({ area: entry.area, label: entry.label, status: 'MISSING_RULE' });
          continue;
        }
        if (top.checkoutServiceability !== 'SUPPORTED') {
          areas.push({
            area: entry.area,
            label: entry.label,
            status: 'UNVERIFIED_RULE',
            ruleId: top.id,
            ruleName: top.name,
            revision: top.version,
            amount: top.flatAmount,
            currency: top.currencyCode,
            shadowedByUnverifiedRule: top.name,
          });
          continue;
        }
        if (homeDeliveryStatus !== 'ACTIVE') {
          areas.push({
            area: entry.area,
            label: entry.label,
            status: 'DELIVERY_METHOD_MISSING',
            ruleId: top.id,
            ruleName: top.name,
            revision: top.version,
            amount: top.flatAmount,
            currency: top.currencyCode,
          });
          continue;
        }
        const matchedRule = policyInfo.deliveryRules.find(
          (rule) => rule.id === top.id && rule.revision === top.version,
        );
        areas.push({
          area: entry.area,
          label: entry.label,
          status: policyInfo.status !== 'ACTIVE' || matchedRule ? 'READY' : 'POLICY_MISMATCH',
          ruleId: top.id,
          ruleName: top.name,
          revision: top.version,
          amount: top.flatAmount,
          currency: top.currencyCode,
        });
      }

      const dynamicMode = !policyInfo.bKash && !policyInfo.nagad;
      const configuredMap = await commerce.methodConfigurations?.(database.db, organizationId);
      const paymentMethods: CheckoutMethodDiagnosticDto[] = [];
      for (const method of ['COD', 'BKASH_MANUAL', 'NAGAD_MANUAL'] as const) {
        const dbRow = paymentRows.find((r: { code: string; status: string }) => r.code === method);
        const enabled = dbRow?.status === 'ACTIVE';
        const dynamicSetup = configuredMap?.get(method);
        const inPolicy = dynamicMode ? Boolean(dynamicSetup || policyInfo.status === 'ACTIVE') : policyInfo.configuredMethods.includes(method);
        const hasAreaMatch = dynamicMode
          ? Boolean(dynamicSetup?.deliveryAreas.length)
          : areas.some(
              (a) =>
                a.status === 'READY' &&
                policyInfo.deliveryRules.some(
                  (r) => r.id === a.ruleId && r.revision === a.revision && r.methods.includes(method),
                ),
            );
        const ready = readyMethods.includes(method);
        let setupValid = dynamicMode ? Boolean(dynamicSetup) : inPolicy;
        if (!dynamicMode && inPolicy && method === 'COD' && policyInfo.codApprovalReference) {
          try {
            await checkoutPaymentConfiguration(
              database.db,
              organizationId,
              { method: 'COD' },
              { allowDisabled: true },
            );
          } catch {
            setupValid = false;
          }
        } else if (!dynamicMode && inPolicy && method === 'BKASH_MANUAL' && policyInfo.bKash) {
          try {
            await checkoutPaymentConfiguration(
              database.db,
              organizationId,
              {
                method: 'BKASH_MANUAL',
                destinationId: policyInfo.bKash.destinationId,
                destinationRevision: policyInfo.bKash.destinationRevision,
                operatingPolicyId: policyInfo.bKash.operatingPolicyId,
              },
              { allowDisabled: true },
            );
          } catch {
            setupValid = false;
          }
        } else if (!dynamicMode && inPolicy && method === 'NAGAD_MANUAL' && policyInfo.nagad) {
          try {
            await checkoutPaymentConfiguration(
              database.db,
              organizationId,
              {
                method: 'NAGAD_MANUAL',
                destinationId: policyInfo.nagad.destinationId,
                destinationRevision: policyInfo.nagad.destinationRevision,
                operatingPolicyId: policyInfo.nagad.operatingPolicyId,
              },
              { allowDisabled: true },
            );
          } catch {
            setupValid = false;
          }
        }
        const reason: CheckoutMethodDiagnosticDto['reason'] = ready
          ? 'READY'
          : !inPolicy
            ? 'NOT_IN_POLICY'
            : !setupValid
              ? 'SETUP_REQUIRED'
              : !enabled
                ? 'DISABLED'
                : !hasAreaMatch
                  ? 'NO_MATCHING_AREA'
                  : 'SETUP_REQUIRED';
        paymentMethods.push({ method, enabled, inPolicy, ready, reason });
      }

      const data: CheckoutReadinessDiagnosticsDto = {
        paused,
        releaseStatus: readyMethods.length ? 'READY' : 'BLOCKED',
        policy: {
          status: policyInfo.status,
          ...(policyInfo.version ? { version: policyInfo.version } : {}),
          ...(policyInfo.expiresAt ? { expiresAt: policyInfo.expiresAt } : {}),
          configuredMethods: policyInfo.configuredMethods,
          expectedOrganizationId: organizationId,
          expectedStorefrontCode: config.storefrontOrganizationCode,
        },
        homeDelivery: { status: homeDeliveryStatus },
        areas,
        paymentMethods,
      };
      return reply.header('Cache-Control', 'no-store').send({ data });
    },
  );

  app.post(
    `${route}/home-delivery/enable`,
    { schema: { headers: organizationHeader } },
    async (request, reply) => {
      const active = await owner(request, 'settings.storefront.manage');
      if (!active) return forbidden(reply);
      const applied = await enableHomeDeliveryMethod(database.db, {
        organizationId: active.organizationId,
        membershipId: active.membershipId,
        actorId: active.actorId,
        requestId: request.id,
      });
      if (!applied) return forbidden(reply);
      return reply.code(204).send();
    },
  );

  for (const action of ['pause', 'resume'] as const)
    app.post(
      `${route}/${action}`,
      {
        bodyLimit: 4096,
        schema: {
          headers: organizationHeader,
          body: Type.Object(
            { reason: Type.String({ minLength: 1, maxLength: 240, pattern: '\\S' }) },
            { additionalProperties: false },
          ),
        },
        preValidation: async (request, reply) => {
          if (
            request.body &&
            typeof request.body === 'object' &&
            Object.keys(request.body).some((key) => key !== 'reason')
          )
            return reply.code(400).send({
              error: { code: 'VALIDATION_FAILED', message: 'Only the change reason is accepted.' },
            });
        },
      },
      async (request, reply) => {
        const active = await owner(request, 'settings.storefront.manage');
        if (!active) return forbidden(reply);
        const paused = action === 'pause';
        if (!paused && (await releaseStatus(active.organizationId)) === 'BLOCKED')
          return reply.code(409).send({
            error: {
              code: 'POLICY_BLOCKED',
              message:
                'Checkout needs an active approval and a configured payment and delivery method.',
            },
          });
        const { reason } = request.body as ChangeCheckoutOrderPauseDto;
        const applied = await changeCheckoutOrderPause(database.db, {
          organizationId: active.organizationId,
          membershipId: active.membershipId,
          actorId: active.actorId,
          requestId: request.id,
          reason: reason.trim(),
          paused,
        });
        if (!applied) return forbidden(reply);
        const status = paused
          ? await releaseStatus(active.organizationId).catch(() => 'BLOCKED' as const)
          : 'READY';
        const data: CheckoutOrderControlDto = { paused, releaseStatus: status };
        return { data };
      },
    );
}
