import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

const [action, service, rootArgument, dependenciesArgument] = process.argv.slice(2);
if (
  !['assemble', 'check'].includes(action) ||
  !['api', 'worker'].includes(service) ||
  !rootArgument
)
  throw new Error(
    'Usage: backend-artifact.mjs assemble|check api|worker <artifact-root> [production-install-root]',
  );

const root = resolve(rootArgument);
const app = 'apps/' + service;
const database = 'packages/database';
const history = 'scripts/check-migration-history.mjs';
const baseline = database + '/migration-history-baseline.json';
const migrationSource = database + '/src/migrations';
const developmentPackages = new Set([
  'vitest',
  'typescript',
  'tsx',
  'next',
  'react',
  'react-dom',
  '@maevelle/testkit',
]);
const unusedAuthPeers = new Set(['next', 'react', 'react-dom', 'vitest']);
const testPath =
  /(?:^|\/)(?:tests?|testing|testkit|fixtures?|__tests__|__mocks__)(?:\/|$)|\.(?:test|spec)\.[^.]+$|(?:^|\/)(?:[\w-]*upgrade-cases?|upgrade-test-cli|benchmark)\.js$/u;
const privateName =
  /^(?:\.env(?:\..*)?|\.git|\.ssh|\.npmrc|id_(?:rsa|ed25519)|.*\.(?:pem|key|pfx|p12|dump|sqlite3?|tar|tgz|zip))$/iu;
const apiOnly = new Set([
  'apps/api/dist/src/bootstrap-owner.js',
  database + '/dist/src/migrate-cli.js',
  database + '/dist/src/staging-seed.js',
]);

function readManifest(directory) {
  return JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
}

// Resolve the workspace subset from declared runtime edges. The frozen install
// owns third-party versions, optional native packages and pnpm's link topology.
function workspaceClosure(read) {
  const projects = new Map();
  function visit(path) {
    if (projects.has(path)) return;
    const manifest = read(path);
    projects.set(path, manifest);
    for (const [name, version] of Object.entries(manifest.dependencies ?? {})) {
      if (!version.startsWith('workspace:')) continue;
      const match = /^@maevelle\/([a-z-]+)$/u.exec(name);
      if (!match) throw new Error('Unexpected workspace dependency: ' + name);
      visit('packages/' + match[1]);
    }
  }
  visit(app);
  return projects;
}

function runtimeJavaScript(path) {
  return (
    path.endsWith('.js') &&
    !testPath.test(path) &&
    !path.startsWith(database + '/dist/src/seed/') &&
    !path.startsWith(database + '/dist/src/imports/skybuy/cli.') &&
    !path.startsWith(database + '/dist/src/imports/skybuy/apply-cli.') &&
    (service === 'api' || !apiOnly.has(path))
  );
}

function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, verbatimSymlinks: true });
}

function copyRuntimeDependencies(projects, dependencyRoot) {
  const store = join(dependencyRoot, 'node_modules', '.pnpm');
  const visited = new Set();

  function copyLink(link) {
    const path = relative(dependencyRoot, link);
    const target = realpathSync(link);
    if (!lstatSync(link).isSymbolicLink()) throw new Error('Expected pnpm package link: ' + path);
    if (!target.startsWith(store + sep)) {
      if (!projects.has(relative(dependencyRoot, target)))
        throw new Error('Unexpected linked workspace package: ' + path);
      copy(link, join(root, path));
      return;
    }
    copy(link, join(root, path));
    if (visited.has(target)) return;
    visited.add(target);

    const manifest = readManifest(target);
    if (developmentPackages.has(manifest.name) || manifest.name.startsWith('@vitest/'))
      throw new Error('Unexpected backend dependency: ' + manifest.name);
    copy(target, join(root, relative(dependencyRoot, target)));
    const modules = dirname(manifest.name.startsWith('@') ? dirname(target) : target);
    const dependencies = new Set([
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.optionalDependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}),
    ]);
    for (const name of dependencies) {
      // The Fastify integration uses Better Auth's Node handler and Kysely
      // adapter. Its optional UI and test integrations are used outside this image.
      if (
        manifest.name === 'better-auth' &&
        unusedAuthPeers.has(name) &&
        manifest.peerDependenciesMeta?.[name]?.optional &&
        !(name in (manifest.dependencies ?? {}))
      )
        continue;
      const dependency = join(modules, name);
      if (existsSync(dependency)) copyLink(dependency);
      else if (
        name in (manifest.dependencies ?? {}) &&
        !(name in (manifest.optionalDependencies ?? {}))
      )
        throw new Error('Unresolved transitive dependency: ' + manifest.name + ' -> ' + name);
    }
  }

  for (const [path, manifest] of projects)
    for (const name of Object.keys(manifest.dependencies ?? {}))
      copyLink(join(dependencyRoot, path, 'node_modules', name));
}

function assemble() {
  const dependencyRoot = resolve(dependenciesArgument);
  const projects = workspaceClosure((path) => readManifest(path));
  copyRuntimeDependencies(projects, dependencyRoot);
  for (const [path, manifest] of projects) {
    const destination = join(root, path);
    // Keep only executable export targets. Removed test and development exports
    // stay available in the repository and in the API verification stage.
    const exports = Object.fromEntries(
      Object.entries(manifest.exports ?? {}).flatMap(([name, entry]) => {
        const target = typeof entry === 'string' ? entry : entry.default;
        if (!target?.startsWith('./dist/'))
          throw new Error('Unrecognized export ' + path + ' ' + name);
        return runtimeJavaScript(path + '/' + target.slice(2)) ? [[name, target]] : [];
      }),
    );
    const runtimeManifest = {
      name: manifest.name,
      version: manifest.version,
      type: manifest.type,
      ...(manifest.exports ? { exports } : {}),
      ...(manifest.dependencies ? { dependencies: manifest.dependencies } : {}),
    };
    mkdirSync(destination, { recursive: true });
    writeFileSync(
      join(destination, 'package.json'),
      JSON.stringify(runtimeManifest, null, 2) + '\n',
    );

    const output = path + '/dist/src';
    const allowed = readdirSync(output, { recursive: true, withFileTypes: true });
    for (const entry of allowed) {
      const file = join(entry.parentPath, entry.name);
      if (entry.isFile() && runtimeJavaScript(file) && !privateName.test(entry.name)) {
        copy(file, join(root, file));
      }
    }
  }
  if (service === 'api') {
    for (const asset of [history, baseline, migrationSource]) copy(asset, join(root, asset));
  }
}

function check() {
  const projects = workspaceClosure((path) => readManifest(join(root, path)));
  const errors = [];
  const required = [
    app + '/dist/src/server.js',
    ...(service === 'api' ? [...apiOnly, history, baseline, migrationSource + '/index.ts'] : []),
    database + '/dist/src/migrations/index.js',
  ];
  for (const [path, manifest] of projects) {
    for (const target of Object.values(manifest.exports ?? {}))
      required.push(path + '/' + target.slice(2));
  }
  for (const path of required) {
    if (!existsSync(join(root, path))) errors.push('Missing required runtime file: ' + path);
  }

  function inspect(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name);
      const path = relative(root, file);
      if (privateName.test(entry.name) || testPath.test(path)) {
        errors.push('Forbidden project artifact: ' + path);
        continue;
      }
      if (entry.name === 'node_modules' && entry.isDirectory()) {
        // Dependency package contents are third-party. Inspect the workspace and
        // local links independently and refuse core build/test tool installations.
        for (const name of developmentPackages) {
          if (existsSync(join(file, name)))
            errors.push('Development dependency present: ' + path + '/' + name);
        }
        if (path === 'node_modules') {
          const store = join(file, '.pnpm');
          if (!existsSync(store)) errors.push('Missing pnpm virtual store');
          else if (
            readdirSync(store).some((name) =>
              /^(?:vitest|typescript|tsx|next|react|react-dom|@vitest\+[^@]+)@/u.test(name),
            )
          )
            errors.push('Development tool present in pnpm virtual store');
        }
        continue;
      }
      if (entry.isDirectory()) {
        inspect(file);
        continue;
      }
      if (entry.isSymbolicLink()) {
        errors.push('Unexpected project link: ' + path);
        continue;
      }
      const project = [...projects.keys()].find((name) => path.startsWith(name + '/'));
      const allowed =
        project &&
        (path === project + '/package.json' ||
          (path.startsWith(project + '/dist/src/') && runtimeJavaScript(path)));
      const auditInput =
        service === 'api' &&
        (path === history ||
          path === baseline ||
          new RegExp('^' + migrationSource + '/(?:index|\\d{4}_[a-z0-9_]+)\\.ts$', 'u').test(path));
      if (!allowed && !auditInput) errors.push('Unexpected project artifact: ' + path);
      if (
        /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9_]{20,}\b/u.test(
          readFileSync(file, 'utf8'),
        )
      )
        errors.push('High-confidence credential material in ' + path);
    }
  }

  for (const [path, manifest] of projects) {
    for (const [name, version] of Object.entries(manifest.dependencies ?? {})) {
      const dependency = join(root, path, 'node_modules', name);
      if (!existsSync(dependency)) {
        errors.push('Unresolved dependency: ' + path + ' -> ' + name);
        continue;
      }
      const actual = realpathSync(dependency);
      const expected = version.startsWith('workspace:')
        ? join(root, 'packages', basename(name))
        : join(root, 'node_modules', '.pnpm') + sep;
      if (version.startsWith('workspace:') ? actual !== expected : !actual.startsWith(expected))
        errors.push('Unexpected dependency target: ' + path + ' -> ' + name);
    }
  }

  inspect(root);
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(
    service + ' artifact verified across ' + projects.size + ' runtime workspace packages',
  );
}

if (action === 'assemble') assemble();
else {
  if (process.getuid?.() !== 1001 || lstatSync(root).uid !== 0)
    throw new Error('Expected nonroot service UID 1001 and root-owned artifact root');
  check();
}
