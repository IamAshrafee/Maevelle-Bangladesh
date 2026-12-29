import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { checkAdminRoutes } from './hardening-routes.mjs';

const tracked = spawnSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '*.ts', '*.tsx', '*.mjs'],
  {
    encoding: 'utf8',
    shell: false,
  },
);
if (tracked.status !== 0) process.exit(tracked.status ?? 1);
const files = tracked.stdout.trim().split(/\r?\n/u).filter(Boolean).filter(existsSync);
const failures = [];

function withoutReviewedAdminThemeSink(file, source) {
  if (file !== 'apps/admin/app/layout.tsx') return source;
  const sink =
    /<script\s+nonce=\{requestHeaders\.get\(documentNonceHeader\) \?\? undefined\}\s+dangerouslySetInnerHTML=\{\{ __html: THEME_INIT_SCRIPT \}\}\s*\/>/u;
  const binding = "import { THEME_INIT_SCRIPT, ThemeProvider } from '@/components/theme-provider';";
  if (!source.split(/\r?\n/u).includes(binding)) return source;

  // The first-paint script interpolates only the checked-in storage key.
  // Stored preference values are compared with a fixed set in the browser.
  // Require review when either declaration changes, and leave other sinks visible.
  const bootstrap = readFileSync('apps/admin/components/theme-provider.tsx', 'utf8')
    .split(/\r?\n/u)
    .filter((line) => /^export const THEME_(STORAGE_KEY|INIT_SCRIPT) = /u.test(line));
  const digest = createHash('sha256').update(bootstrap.join('\n')).digest('hex');
  return digest === 'fa78490820faeefdcad303b6b382b66faa62fcb4a1a89fd75a6949cdefefef08'
    ? source.replace(sink, '')
    : source;
}

for (const file of files) {
  const source = readFileSync(file, 'utf8');
  const withoutThemeSink = withoutReviewedAdminThemeSink(file, source);
  // Contact serializes its metadata as inert JSON and escapes every opening tag.
  const htmlSinkSource =
    file === 'apps/storefront/app/(storefront)/contact/page.tsx'
      ? withoutThemeSink.replace(
          /<script\s+dangerouslySetInnerHTML=\{\{\s*__html:\s*JSON\.stringify\(jsonLd\)\.replace\(\/<\/g, '\\\\u003c'\),\s*\}\}\s+type="application\/ld\+json"\s*\/>/u,
          '',
        )
      : withoutThemeSink;
  if (/\beval\s*\(|new\s+Function\s*\(/u.test(source))
    failures.push(`${file}: executable string evaluation`);
  if (/document\.write\s*\(|\.innerHTML\s*=/u.test(source))
    failures.push(`${file}: unsafe browser HTML sink`);
  if (
    /dangerouslySetInnerHTML/u.test(htmlSinkSource) &&
    !file.endsWith('products/[handle]/page.tsx') &&
    !file.endsWith('scripts/check-hardening.mjs')
  )
    failures.push(`${file}: unreviewed React HTML sink`);
  if (/AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/u.test(source))
    failures.push(`${file}: credential material`);
}

const appSource = readFileSync('apps/api/src/app.ts', 'utf8');
for (const requirement of [
  'ORIGIN_REJECTED',
  'x-content-type-options',
  'content-security-policy',
  '/auth/',
  '/storefront/v1/reviews',
  '/storefront/v1/orders/confirmation',
]) {
  if (!appSource.includes(requirement))
    failures.push(`API hardening requirement missing: ${requirement}`);
}

const routeFiles = files.filter(
  (file) =>
    (file.startsWith('apps/api/src/routes/') ||
      file === 'apps/api/src/security/traffic-routes.ts') &&
    file.endsWith('.ts') &&
    !file.endsWith('.test.ts') &&
    !file.endsWith('.spec.ts'),
);
const routes = checkAdminRoutes(routeFiles.map((file) => resolve(file)));
failures.push(...routes.failures);

if (failures.length > 0) {
  console.error('Hardening check failed:\n' + failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}
console.log(
  `Hardening check passed across ${files.length} TypeScript/JavaScript sources and ${routes.count} Admin handlers in ${routeFiles.length} API route modules.`,
);
