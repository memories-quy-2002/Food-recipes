import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(testDirectory, '../../..');
const workflowPath = path.join(repositoryRoot, '.github/workflows/quality-gates.yml');
const productionMigrationWorkflowPath = path.join(
  repositoryRoot,
  '.github/workflows/production-migrate.yml',
);
const baselineWorkflowPath = path.join(
  repositoryRoot,
  '.github/workflows/production-prisma-baseline.yml',
);
const productionDemoResetWorkflowPath = path.join(
  repositoryRoot,
  '.github/workflows/production-demo-reset.yml',
);
const [
  workflow,
  productionMigrationWorkflow,
  baselineWorkflow,
  productionDemoResetWorkflow,
] = await Promise.all([
  readFile(workflowPath, 'utf8'),
  readFile(productionMigrationWorkflowPath, 'utf8'),
  readFile(baselineWorkflowPath, 'utf8'),
  readFile(productionDemoResetWorkflowPath, 'utf8'),
]);

const jobsSectionMatch = workflow.match(/^jobs:\r?\n([\s\S]*)$/m);
assert.ok(jobsSectionMatch, 'workflow must define a jobs section');
const jobsSection = jobsSectionMatch[1];
const jobMatches = [...jobsSection.matchAll(/^  ([A-Za-z0-9_-]+):\r?$/gm)];
const jobs = Object.fromEntries(
  jobMatches.map((match, index) => [
    match[1],
    jobsSection.slice(match.index, jobMatches[index + 1]?.index ?? jobsSection.length),
  ]),
);

const expectedJobs = ['static', 'backend', 'frontend', 'frontend-e2e', 'real-stack-e2e'];

assert.deepEqual(Object.keys(jobs), ['changes', ...expectedJobs], 'quality gates must include change detection before package jobs');
assert.match(workflow, /^  pull_request:\s*$/m, 'workflow must run for pull requests');
assert.match(
  workflow,
  /^  push:\r?\n    branches:\r?\n      - master\s*$/m,
  'workflow must run for pushes to the repository release branch master',
);
assert.match(workflow, /^permissions:\r?\n  contents: read\r?\n  pull-requests: read\s*$/m, 'workflow must keep read-only repository permissions');

const assertJobContains = (jobName, pattern, message) => {
  assert.match(jobs[jobName], pattern, message ?? `${jobName} must contain ${pattern}`);
};
assertJobContains('changes', /dorny\/paths-filter@v4/, 'changes must use the maintained path filter action');
assertJobContains('changes', /frontend:\s*\r?\n\s+- 'src\/frontend\/\*\*'/, 'changes must detect frontend paths');
assertJobContains('changes', /backend:\s*\r?\n\s+- 'src\/backend\/\*\*'/, 'changes must detect backend paths');
assertJobContains('changes', /cross:\s*\r?\n\s+- '\.github\/\*\*'/, 'changes must detect cross-package paths');
assertJobContains('static', /actions\/setup-node@v(?:[4-9]|[1-9]\d+)[\s\S]*node-version: 24/, 'static validators must use Node 24');
for (const validator of [
  'ci-workflow.validation.mjs',
  'prisma-baseline.validation.mjs',
  'recipe-duration-migration.validation.mjs',
  'user-food-preferences-migration.validation.mjs',
  'docker-infrastructure.validation.mjs',
  'backend-product-security.validation.mjs',
  'production-demo-reset.validation.mjs',
  'kitchen-loop-migration.validation.mjs',
]) {
  assertJobContains('static', new RegExp(validator.replace('.', '\\.')));
}

for (const jobName of ['backend', 'frontend', 'frontend-e2e', 'real-stack-e2e']) {
  assertJobContains(jobName, /pnpm\/action-setup@v(?:[4-9]|[1-9]\d+)[\s\S]*version: 11\.18\.0/);
  assertJobContains(jobName, /actions\/setup-node@v(?:[4-9]|[1-9]\d+)[\s\S]*node-version: 24/);
  assertJobContains(jobName, /pnpm install --frozen-lockfile/);
}

assertJobContains('backend', /needs:\s*changes/, 'backend must depend on change detection');
assertJobContains('backend', /needs\.changes\.outputs\.backend == 'true'/, 'backend must run for backend changes');
assertJobContains('frontend', /needs:\s*changes/, 'frontend must depend on change detection');
assertJobContains('frontend', /needs\.changes\.outputs\.frontend == 'true'/, 'frontend must run for frontend changes');

assertJobContains('backend', /pnpm prisma:validate/);
assertJobContains('backend', /pnpm prisma:generate/);
assertJobContains('backend', /pnpm check/);
assertJobContains('backend', /pnpm test:e2e/);
assertJobContains('backend', /pnpm build/);
assertJobContains('backend', /Generate ephemeral test JWT secret[\s\S]*?randomBytes\(48\)\.toString\('base64url'\)/);
assert.match(jobs.backend, /POSTGRES_PASSWORD: \$\{\{ format\('ci-\{0\}-\{1\}', github\.run_id, github\.run_attempt\) \}\}/);
assert.match(jobs.backend, /DATABASE_URL: postgresql:\/\/postgres:\$\{\{ format\('ci-\{0\}-\{1\}', github\.run_id, github\.run_attempt\) \}\}@localhost:5432\/food_recipes_ci_test/);
assert.match(jobs.backend, /FOOD_RECIPES_POSTGRES_TEST_URL: postgresql:\/\/postgres:\$\{\{ format\('ci-\{0\}-\{1\}', github\.run_id, github\.run_attempt\) \}\}@localhost:5432\/food_recipes_ci_test/);
assertJobContains('frontend', /pnpm check/);
assertJobContains('frontend', /pnpm build/);
assertJobContains('frontend-e2e', /needs:\s*changes/);
assertJobContains('frontend-e2e', /pnpm exec playwright install --with-deps chromium/);
assertJobContains('frontend-e2e', /pnpm test:e2e:ci/);
assertJobContains('frontend-e2e', /actions\/upload-artifact@v(?:[4-9]|[1-9]\d+)/);
assertJobContains('real-stack-e2e', /needs:\s*changes/);
assertJobContains('real-stack-e2e', /needs\.changes\.outputs\.(?:frontend|backend|cross) == 'true'/);
assertJobContains('real-stack-e2e', /image:\s*postgres:17-alpine/);
assertJobContains('real-stack-e2e', /pnpm prisma:migrate:deploy/);
assertJobContains('real-stack-e2e', /pnpm prisma:seed/);
assertJobContains('real-stack-e2e', /pnpm demo:verify/);
assertJobContains('real-stack-e2e', /Generate ephemeral test JWT secret[\s\S]*?randomBytes\(48\)\.toString\('base64url'\)/);
assertJobContains(
  'real-stack-e2e',
  /Build frontend for PostgreSQL preview[\s\S]*?working-directory: src\/frontend[\s\S]*?VITE_API_BASE_URL: http:\/\/127\.0\.0\.1:3000[\s\S]*?run: pnpm build[\s\S]*?Run PostgreSQL-backed browser journeys/,
  'real-stack-e2e must build Vite output before starting its preview server',
);
assertJobContains('real-stack-e2e', /pnpm exec playwright install --with-deps chromium/);
assertJobContains('real-stack-e2e', /pnpm test:e2e:real/);
assert.match(jobs['real-stack-e2e'], /POSTGRES_PASSWORD: \$\{\{ format\('ci-\{0\}-\{1\}', github\.run_id, github\.run_attempt\) \}\}/);
assert.match(jobs['real-stack-e2e'], /DATABASE_URL: postgresql:\/\/postgres:\$\{\{ format\('ci-\{0\}-\{1\}', github\.run_id, github\.run_attempt\) \}\}@localhost:5432\/food_recipes_real_e2e/);
assertJobContains('real-stack-e2e', /actions\/upload-artifact@v(?:[4-9]|[1-9]\d+)/);
assertJobContains('backend', /docker build --target runtime[\s\S]*src\/backend\/Dockerfile src\/backend/);
assert.doesNotMatch(jobs.frontend, /playwright/i, 'frontend quality gates must not run Playwright journeys');
assert.doesNotMatch(jobs.frontend, /actions\/upload-artifact@v\d+/, 'frontend quality gates must not upload Playwright artifacts');
assert.doesNotMatch(workflow, /contents:\s*write/i, 'quality gates must never request write permissions');
assert.doesNotMatch(workflow, /git push/i, 'quality gates must never push generated changes');
assert.doesNotMatch(workflow, /prisma migrate reset/i, 'CI must never reset a data-bearing database');
assert.doesNotMatch(workflow, /^\s*JWT_SECRET:/m, 'CI JWT secrets must be generated per run, not hardcoded in workflow YAML');

for (const [workflowName, productionWorkflow] of [
  ['production migration', productionMigrationWorkflow],
  ['production baseline', baselineWorkflow],
  ['production demo reset', productionDemoResetWorkflow],
]) {
  assert.match(
    productionWorkflow,
    /gh run list \\\r?\n\s+--repo "\$GITHUB_REPOSITORY" \\\r?\n\s+--workflow quality-gates\.yml/,
    `${workflowName} CI lookup must select its repository without depending on a checked-out git worktree`,
  );
}

assert.match(
  baselineWorkflow,
  /^on:\r?\n  workflow_dispatch:/m,
  'production baseline must only be manually dispatched',
);
assert.doesNotMatch(
  baselineWorkflow,
  /^  (?:push|pull_request):/m,
  'production baseline must never run automatically',
);
assert.match(
  baselineWorkflow,
  /if:\s*\$\{\{ inputs\.confirm == 'BASELINE' \}\}/,
  'production baseline must require explicit BASELINE confirmation',
);
assert.match(
  baselineWorkflow,
  /DATABASE_URL:\s*\$\{\{ secrets\.PRODUCTION_DATABASE_URL \}\}/,
  'production baseline must use the production database secret',
);
assert.match(
  baselineWorkflow,
  /prisma migrate resolve --applied 0_init --config prisma\.config\.ts/,
  'production baseline must mark only 0_init as applied',
);
assert.match(
  baselineWorkflow,
  /pnpm prisma:migrate:deploy/,
  'production baseline must deploy remaining migrations after resolving 0_init',
);
assert.doesNotMatch(
  baselineWorkflow,
  /prisma migrate reset/i,
  'production baseline must never reset the production database',
);

console.log('CI workflow validation passed for master release flow, Node 24, quality gates, and guarded production baseline/migrations.');
