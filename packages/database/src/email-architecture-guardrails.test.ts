import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EMAIL_LIGHT_COLORS } from './email-ui/index.js';
import { isUnsubscribableNotificationPolicy } from './email-unsubscribe.js';

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(thisDir, '..', '..', '..');

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

function collectSourceFiles(relativeDir: string): string[] {
  const absoluteDir = path.join(repoRoot, relativeDir);
  const entries = readdirSync(absoluteDir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (['node_modules', '.next', '.git', 'dist', 'coverage'].includes(entry.name)) continue;
    const rel = path.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(rel));
    } else if (/\.(?:ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      files.push(rel);
    }
  }
  return files;
}

function extractCssToken(themeCss: string, tokenName: string): string | null {
  const match = themeCss.match(new RegExp(`${tokenName}:\\s*(#[0-9a-fA-F]{3,8});`));
  return match?.[1]?.toLowerCase() ?? null;
}

describe('email architecture guardrails', () => {
  it('routes every email template module through @maevelle/database/email-ui with zero <pre> wrappers', () => {
    const templateModules = [
      'packages/database/src/email-templates.ts',
      'packages/database/src/shopper-auth-email.ts',
      'packages/database/src/staff-verification-email.ts',
      'packages/database/src/staff-security-notice.ts',
      'packages/database/src/review-invitation-email.ts',
      'packages/database/src/review-response-email.ts',
      'packages/database/src/contact-email.ts',
      'packages/database/src/iam-invitations.ts',
      'packages/database/src/notifications.ts',
      'apps/worker/src/invitation-email-adapter.ts',
    ];

    for (const file of templateModules) {
      const content = readRepoFile(file);
      expect(content, `${file} must import email-ui`).toMatch(/email-ui/);
      expect(content, `${file} must not emit <pre> email wrappers`).not.toContain('<pre>');
      expect(content, `${file} must not concatenate raw BDT decimals`).not.toMatch(/BDT \$\{/);
    }
  });

  it('forbids drifted legacy hex codes and hardcoded personal Gmail fallbacks across code and .env.example', () => {
    const scannedFiles = [
      ...collectSourceFiles('packages/database/src'),
      ...collectSourceFiles('packages/config/src'),
      ...collectSourceFiles('packages/contracts/src'),
      ...collectSourceFiles('apps/api/src'),
      ...collectSourceFiles('apps/worker/src'),
      ...collectSourceFiles('apps/admin/components/email'),
      '.env.example',
    ];

    const forbidden = ['#6d1f36', '#f6f3ee', '#fff3cd', 'maevellebangladesh@gmail.com'];
    for (const file of scannedFiles) {
      const lower = readRepoFile(file).toLowerCase();
      for (const token of forbidden) {
        expect(lower, `${file} contains forbidden legacy value "${token}"`).not.toContain(token);
      }
    }
  });

  it('locks EMAIL_LIGHT_COLORS in exact parity with apps/storefront/styles/theme.css', () => {
    const themeCss = readRepoFile('apps/storefront/styles/theme.css');
    expect(EMAIL_LIGHT_COLORS.canvas).toBe(extractCssToken(themeCss, '--color-background'));
    expect(EMAIL_LIGHT_COLORS.surfaceMuted).toBe(extractCssToken(themeCss, '--color-surface-muted'));
    expect(EMAIL_LIGHT_COLORS.ink).toBe(extractCssToken(themeCss, '--color-foreground'));
    expect(EMAIL_LIGHT_COLORS.inkMuted).toBe(extractCssToken(themeCss, '--color-foreground-muted'));
    expect(EMAIL_LIGHT_COLORS.inkSubtle).toBe(extractCssToken(themeCss, '--color-foreground-subtle'));
    expect(EMAIL_LIGHT_COLORS.primary).toBe(extractCssToken(themeCss, '--color-primary'));
    expect(EMAIL_LIGHT_COLORS.tones.warning.bg).toBe(extractCssToken(themeCss, '--color-warning-subtle'));
    expect(EMAIL_LIGHT_COLORS.tones.warning.fg).toBe(extractCssToken(themeCss, '--color-warning-foreground'));
  });

  it('keeps the Admin EmailPreviewFrame iframe strictly sandbox=""', () => {
    const previewFrame = readRepoFile('apps/admin/components/email/email-preview-frame.tsx');
    expect(previewFrame).toContain('sandbox=""');
    expect(previewFrame).not.toContain('allow-scripts');
    expect(previewFrame).not.toContain('allow-same-origin');
  });

  it('prevents mandatory operational and security emails from ever being unsubscribe-eligible', () => {
    for (const mandatoryType of [
      'ORDER_PLACED',
      'ORDER_CONFIRMED',
      'PAYMENT_VERIFIED',
      'ORDER_DISPATCHED',
      'DELIVERY_COMPLETED',
      'REFUND_COMPLETED',
      'SHOPPER_ACCOUNT_VERIFICATION',
      'SHOPPER_PASSWORD_RESET',
      'SHOPPER_EMAIL_CHANGE_VERIFICATION',
      'SHOPPER_EMAIL_CHANGED_NOTICE',
      'IAM_EMAIL_VERIFICATION_CODE',
      'IAM_EMAIL_CHANGE_CODE',
      'IAM_PASSWORD_CHANGED',
    ]) {
      expect(
        isUnsubscribableNotificationPolicy({
          notificationType: mandatoryType,
          deliveryRequirement: mandatoryType.startsWith('ORDER_') || mandatoryType.startsWith('PAYMENT_') || mandatoryType.startsWith('DELIVERY_') || mandatoryType.startsWith('REFUND_') ? 'REQUIRED_OPERATIONAL' : 'OPTIONAL',
          category: mandatoryType.startsWith('SHOPPER_') || mandatoryType.startsWith('IAM_') ? 'SECURITY' : 'TRANSACTIONAL',
        }),
        `${mandatoryType} must never be unsubscribe-eligible`,
      ).toBe(false);
    }

    expect(
      isUnsubscribableNotificationPolicy({
        notificationType: 'REVIEW_REQUEST',
        deliveryRequirement: 'OPTIONAL',
        category: 'TRANSACTIONAL',
      }),
    ).toBe(true);
    expect(
      isUnsubscribableNotificationPolicy({
        notificationType: 'MARKETING_CAMPAIGN',
        deliveryRequirement: 'OPTIONAL',
        category: 'MARKETING',
      }),
    ).toBe(true);
  });
});
