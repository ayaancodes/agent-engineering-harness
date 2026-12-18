import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import * as harness from '../lib/harness.mjs';

function fixture(context, script = 'console.log("PRIVATE_LOG_MARKER")') {
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'harness-receipt-'));
  context.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const root = path.join(parent, 'task');
  harness.init(root, {
    version: 1, id: 'PRIVATE_TASK_ID', goal: 'PRIVATE_GOAL', author: 'PRIVATE_AUTHOR',
    acceptance: ['PRIVATE_ACCEPTANCE'],
    checks: [{ id: 'unit', script: 'private-filename.mjs', timeoutMs: 1000 }],
  }, { version: 1, id: 'PRIVATE_PROFILE', boundaries: ['PRIVATE_BOUNDARY'] });
  fs.writeFileSync(path.join(root, 'workspace/private-filename.mjs'), script);
  return root;
}
function cli(root) {
  return JSON.parse(execFileSync(process.execPath, ['bin/harness.mjs', 'receipt', root], { encoding: 'utf8' }));
}
const run = root => harness.check(root, harness.snapshot(root).fingerprint, true);
async function reviewed(root, verdict = 'pass') {
  const current = harness.status(root);
  return harness.recordReview(root, {
    version: 1, fingerprint: current.fingerprint, runId: current.runId,
    reviewer: 'PRIVATE_REVIEWER', verdict,
    scope: ['correctness', 'scope', 'security'],
    findings: [{ severity: verdict === 'pass' ? 'low' : 'high', text: 'PRIVATE_FINDING_TEXT' }],
  });
}
async function ready(root) {
  const result = await run(root);
  const review = await reviewed(root);
  await harness.decide(root, 'PRIVATE_OPERATOR', result.fingerprint, 'approve', result.id, review.id);
}
function diskSnapshot(root) {
  const files = [];
  function walk(directory) {
    for (const name of fs.readdirSync(directory).sort()) {
      const file = path.join(directory, name);
      const stat = fs.lstatSync(file);
      files.push([path.relative(root, file), stat.mode, stat.mtimeMs,
        stat.isFile() ? fs.readFileSync(file).toString('base64') : null]);
      if (stat.isDirectory()) walk(file);
    }
  }
  walk(root);
  return files;
}

test('CLI draft receipt has versioned minimal shape and preserves status/handoff shapes', context => {
  const root = fixture(context);
  const priorStatus = harness.status(root);
  const priorHandoff = harness.handoff(root);
  const result = cli(root);
  assert.deepEqual(result, {
    version: 1, kind: 'task_receipt', state: 'draft', fingerprint: priorStatus.fingerprint,
    latestRun: null, latestReview: null, latestDecision: null, externalReleasePerformed: false,
  });
  assert.deepEqual(harness.status(root), priorStatus);
  assert.deepEqual(harness.handoff(root), priorHandoff);
});
test('CLI failed receipt exposes current failing outcomes without raw logs', async context => {
  const root = fixture(context, 'console.log("PRIVATE_LOG_MARKER");process.exit(3)');
  await run(root);
  const result = cli(root);
  assert.equal(result.state, 'checks_failed');
  assert.equal(result.latestRun.applicable, true);
  assert.deepEqual(result.latestRun.checks, [{ id: 'unit', code: 3, signal: null,
    executionError: false, timedOut: false, overflow: false, passed: false, applicable: true }]);
  assert.equal(JSON.stringify(result).includes('PRIVATE_LOG_MARKER'), false);
});
test('CLI ready receipt counts severities, omits private fields and makes no disk changes', async context => {
  const root = fixture(context);
  await ready(root);
  await harness.note(root, 'PRIVATE_OPERATOR', 'PRIVATE_NOTE');
  const before = diskSnapshot(root);
  const result = cli(root);
  assert.deepEqual(diskSnapshot(root), before);
  assert.equal(result.state, 'ready');
  assert.equal(result.latestRun.applicable, true);
  assert.equal(result.latestReview.applicable, true);
  assert.equal(result.latestDecision.applicable, true);
  assert.deepEqual(result.latestReview.findingsBySeverity, { info: 0, low: 1, medium: 0, high: 0, critical: 0 });
  assert.equal(result.latestDecision.reviewId, result.latestReview.id);
  assert.equal(result.latestDecision.runId, result.latestRun.id);
  const serialized = JSON.stringify(result);
  for (const excluded of ['PRIVATE_', 'private-filename', 'console.log', 'output', 'author', 'reviewer', 'operator', 'goal', 'acceptance', 'notes']) {
    assert.equal(serialized.includes(excluded), false, excluded);
  }
  assert.equal(result.state, harness.status(root).state);
});
test('CLI stale receipt retains history but marks every evidence record inapplicable', async context => {
  const root = fixture(context);
  await ready(root);
  fs.appendFileSync(path.join(root, 'workspace/private-filename.mjs'), '\n');
  const result = cli(root);
  assert.equal(result.state, 'stale');
  for (const record of [result.latestRun, ...result.latestRun.checks, result.latestReview, result.latestDecision]) {
    assert.equal(record.applicable, false);
  }
  assert.notEqual(result.fingerprint, result.latestRun.fingerprint);
});
test('same-source rerun invalidates old review and decision in receipt', async context => {
  const root = fixture(context);
  await ready(root);
  const old = cli(root);
  await run(root);
  const result = cli(root);
  assert.equal(result.fingerprint, old.fingerprint);
  assert.equal(result.state, 'checked');
  assert.notEqual(result.latestRun.id, old.latestRun.id);
  assert.equal(result.latestRun.applicable, true);
  assert.equal(result.latestReview.applicable, false);
  assert.equal(result.latestDecision.applicable, false);
});
test('replacement review invalidates old decision, including failed review', async context => {
  const root = fixture(context);
  await ready(root);
  await reviewed(root);
  const replaced = cli(root);
  assert.equal(replaced.state, 'reviewed');
  assert.equal(replaced.latestReview.applicable, true);
  assert.equal(replaced.latestDecision.applicable, false);
  await reviewed(root, 'fail');
  const failed = cli(root);
  assert.equal(failed.state, 'review_failed');
  assert.equal(failed.latestReview.applicable, true);
  assert.deepEqual(failed.latestReview.findingsBySeverity, { info: 0, low: 0, medium: 0, high: 1, critical: 0 });
  assert.equal(failed.latestDecision.applicable, false);
});
test('receipt rejects unsupported options and reads without acquiring a writer lock', context => {
  const root = fixture(context);
  const lock = path.join(root, '.harness/lock');
  fs.mkdirSync(lock);
  assert.equal(cli(root).state, 'draft');
  const result = spawnSync(process.execPath, ['bin/harness.mjs', 'receipt', root, '--detailed'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unknown/);
});
