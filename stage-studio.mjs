// Node 24. Run from a fresh, complete checkout of this branch.
// node stage-studio.mjs             Build, run tests and perform an offline upload rehearsal.
// node stage-studio.mjs --stage     Also check the existing Worker and schema before uploading.
// Uses Wrangler's normal account authentication. No tokens belong in this file or in chat.
// This helper cannot change live traffic, apply migrations, set secrets or send email.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';

const { values } = parseArgs({ options: { stage: { type: 'boolean' } }, strict: true });
const release = '88519ea22969c0849904eee339b6171ff7290f6f';
const current = '37451c72-';
const root = fileURLToPath(new URL('.', import.meta.url));
const studio = join(root, 'studio');
const wrangler = join(studio, 'node_modules', '.bin', 'wrangler');
const executable = name => process.platform === 'win32' ? name + '.cmd' : name;
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' };

function run(name, args, cwd = studio, capture = false) {
  const r = spawnSync(name, args, { cwd, env, encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
  if (r.error || r.status !== 0) throw Error(name + ' ' + args[0] + ' failed. Stopping.');
  return r.stdout?.trim();
}
function git(...args) { return run('git', args, root, true); }
function cloud(...args) { return run(executable(wrangler), args); }
function readCloud(...args) {
  return JSON.parse(run(executable(wrangler), [...args, '--json'], studio, true));
}
function checkRelease() {
  assert.equal(git('rev-parse', 'HEAD^'), release, 'Wrong build base. The reviewed revision must be the only parent.');
  assert.equal(git('diff', '--name-only', release, 'HEAD'), 'stage-studio.mjs', 'Unexpected source changes.');
  assert.equal(git('status', '--porcelain'), '', 'Use a clean checkout.');
  const config = JSON.parse(readFileSync(join(studio, 'wrangler.jsonc'), 'utf8'));
  assert.equal(config.name, 'impatient-webinar-studio');
  assert.equal(config.d1_databases[0].database_name, config.name);
  assert.equal(config.workflows[0].name, config.name + '-jobs');
}
function checkVersion() {
  const state = readCloud('deployments', 'status');
  assert.equal(state?.versions?.length, 1, 'Production has multiple versions. Review manually.');
  const version = state.versions[0];
  assert.equal(version.percentage, 100);
  assert.ok(version.version_id?.startsWith(current), 'Live version has changed. Review before staging.');
  return version.version_id;
}
function checkTables() {
  // Metadata only. No access to the contents of attendees, credentials or invites.
  const sql = "SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('question_reviews','webinars')";
  const tables = readCloud('d1', 'execute', 'DB', '--remote', '--command', sql);
  assert.ok(tables[0].success && tables[0].results.length === 2,
    'The Studio tables are incomplete. Review all migrations through 0007. Nothing has been applied.');
}

assert.equal(process.versions.node.split('.')[0], '24', 'Use Node 24 for this release.');
checkRelease();
run(executable('npm'), ['ci', '--no-audit', '--no-fund']);
run(executable('npm'), ['run', 'build']);
run(executable('npm'), ['test']);
run(process.execPath, ['scripts/check-deploy.mjs']);
cloud('versions', 'upload', '--keep-vars', '--config', '.local/check.wrangler.json', '--dry-run');
checkRelease();
if (!values.stage) {
  console.log('Rehearsal passed. No live action. For staging, use an authenticated Wrangler session and --stage.');
} else {
  const before = checkVersion();
  checkTables();
  checkRelease();
  cloud('versions', 'upload', '--keep-vars', '--message', 'Studio 88519ea guest invitations and lobby validation');
  assert.equal(checkVersion(), before, 'Verify production traffic in the dashboard.');
  console.log('Version staged. Production traffic unchanged. Version URLs use real bindings.');
  console.log('Keep traffic on the existing version until the intended isolated practice event passes.');
}
