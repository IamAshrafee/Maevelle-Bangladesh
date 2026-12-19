import { describe, expect, it } from 'vitest';
import { resolveSettingEntry } from './settings.js';

describe('email deployment settings', () => {
  const deployment = {
    nodeEnv: 'production',
    emailEnabled: true,
    emailProvider: 'resend' as const,
    emailFromName: 'Maevelle',
    emailFromAddress: 'orders@maevelle.bd',
    emailReplyTo: 'support@example.com',
  };

  it('uses the actual deployment values when the organization has no overrides', () => {
    const rows = new Map();
    expect(resolveSettingEntry('email.enabled', rows, deployment).effectiveValue).toBe(true);
    expect(resolveSettingEntry('email.provider', rows, deployment).effectiveValue).toBe('resend');
    expect(resolveSettingEntry('email.fromName', rows, deployment).effectiveValue).toBe('Maevelle');
    expect(resolveSettingEntry('email.fromAddress', rows, deployment).effectiveValue).toBe(
      'orders@maevelle.bd',
    );
    expect(resolveSettingEntry('email.replyTo', rows, deployment).effectiveValue).toBe(
      'support@example.com',
    );
  });

  it('preserves an explicit organization setting', () => {
    const rows = new Map([
      ['email.enabled', { value: false, version: 1, updatedAt: '2026-01-01', updatedBy: null }],
    ]);
    const result = resolveSettingEntry('email.enabled', rows, deployment);
    expect(result.effectiveValue).toBe(false);
    expect(result.source).toBe('DATABASE');
  });

  it('shows the provider actually selected by the deployment even if an old override differs', () => {
    const rows = new Map([
      ['email.provider', { value: 'local', version: 1, updatedAt: '2026-01-01', updatedBy: null }],
    ]);
    const result = resolveSettingEntry('email.provider', rows, deployment);
    expect(result.effectiveValue).toBe('resend');
    expect(result.source).toBe('DEPLOYMENT_OVERRIDE');
  });
});
