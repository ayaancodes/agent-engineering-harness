import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { assert, object, task, profile, review, id, text } from './contracts.mjs';

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FILES = 256;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;
export const digest = value => crypto.createHash('sha256').update(value).digest('hex');

function requireRealPath(filePath, directory = false) {
  const stat = fs.lstatSync(filePath);
  assert(!stat.isSymbolicLink() && (directory ? stat.isDirectory() : stat.isFile()),
    `expected real ${directory ? 'directory' : 'file'}: ${path.basename(filePath)}`);
  return stat;
}

function requireSafeRoot(root) {
  const absolute = path.resolve(root);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (fs.existsSync(current)) requireRealPath(current, true);
  }
  return absolute;
}

export function readJSON(filePath) {
  assert(requireRealPath(filePath).size <= MAX_FILE_BYTES, 'JSON too large');
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function atomicWrite(filePath, data) {
  const temporary = `${filePath}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporary, filePath);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

function workspaceFiles(root) {
  const entries = [];
  let totalBytes = 0;
  let nodeCount = 0;
  function walk(directory, prefix = '') {
    for (const name of fs.readdirSync(directory).sort()) {
      assert(++nodeCount <= 512, 'workspace exceeds entry bound');
      const relative = prefix + name;
      const absolute = path.join(directory, name);
      const stat = fs.lstatSync(absolute);
      assert(!stat.isSymbolicLink(), 'workspace symlinks are forbidden');
      if (stat.isDirectory()) {
        walk(absolute, relative + '/');
      } else {
        assert(stat.isFile(), 'workspace special file forbidden');
        assert(stat.size <= MAX_FILE_BYTES, 'workspace file too large');
        totalBytes += stat.size;
        assert(totalBytes <= MAX_TOTAL_BYTES && entries.length < MAX_FILES, 'workspace exceeds bounds');
        entries.push([relative, digest(fs.readFileSync(absolute))]);
      }
    }
  }
  walk(root);
  return entries;
}

function load(root) {
  requireSafeRoot(root);
  requireRealPath(root, true);
  requireRealPath(path.join(root, '.harness'), true);
  requireRealPath(path.join(root, 'workspace'), true);
  const taskSpec = task(readJSON(path.join(root, 'task.json')));
  const profileSpec = profile(readJSON(path.join(root, 'profile.json')));
  const state = readJSON(path.join(root, '.harness', 'state.json'));
  object(state, ['version', 'runs', 'reviews', 'decisions', 'notes'], 'state');
  assert(state.version === 1 && ['runs', 'reviews', 'decisions', 'notes'].every(key => Array.isArray(state[key])), 'invalid state');
  return { taskSpec, profileSpec, state };
}

export function snapshot(root) {
  const { taskSpec, profileSpec } = load(root);
  const entries = workspaceFiles(path.join(root, 'workspace'));
  return {
    fingerprint: digest(JSON.stringify({ task: taskSpec, profile: profileSpec, files: entries })),
    files: entries.map(([name, sha256]) => ({ name, sha256 })),
    task: taskSpec,
    profile: profileSpec,
  };
}

function save(root, state) {
  assert(JSON.stringify(state).length < MAX_FILE_BYTES, 'state limit reached; create a new task');
  atomicWrite(path.join(root, '.harness', 'state.json'), state);
}

async function locked(root, action) {
  requireSafeRoot(root);
  requireRealPath(path.join(root, '.harness'), true);
  const lockPath = path.join(root, '.harness', 'lock');
  fs.mkdirSync(lockPath);
  try {
    return await action();
  } finally {
    fs.rmdirSync(lockPath);
  }
}

export function init(root, taskSpec, profileSpec) {
  task(taskSpec);
  profile(profileSpec);
  requireSafeRoot(root);
  assert(!fs.existsSync(root), 'init requires a new task directory');
  fs.mkdirSync(path.dirname(root), { recursive: true });
  fs.mkdirSync(root);
  fs.mkdirSync(path.join(root, 'workspace'));
  fs.mkdirSync(path.join(root, '.harness'), { mode: 0o700 });
  atomicWrite(path.join(root, 'task.json'), taskSpec);
  atomicWrite(path.join(root, 'profile.json'), profileSpec);
  save(root, { version: 1, runs: [], reviews: [], decisions: [], notes: [] });
  return { created: true, task: taskSpec.id };
}

function evidenceView(current, history) {
  const run = history.runs.at(-1);
  const latestReview = history.reviews.at(-1);
  const decision = history.decisions.at(-1);
  const runApplicable = Boolean(run && run.fingerprint === current.fingerprint);
  const reviewApplicable = Boolean(runApplicable && run.passed && latestReview
    && latestReview.runId === run.id && latestReview.fingerprint === current.fingerprint);
  const decisionApplicable = Boolean(reviewApplicable && latestReview.verdict === 'pass' && decision
    && decision.runId === run.id && decision.reviewId === latestReview.id
    && decision.fingerprint === current.fingerprint);
  let state = 'draft';
  if (run) state = !runApplicable ? 'stale' : run.passed ? 'checked' : 'checks_failed';
  if (reviewApplicable) state = latestReview.verdict === 'pass' ? 'reviewed' : 'review_failed';
  if (decisionApplicable) state = decision.verdict === 'approve' ? 'ready' : 'held';
  return {
    run, latestReview, decision, runApplicable, reviewApplicable, decisionApplicable,
    status: {
      version: 1, task: current.task.id, state, fingerprint: current.fingerprint,
      runId: run?.id ?? null, reviewId: latestReview?.id ?? null, decisionId: decision?.id ?? null,
      externalReleasePerformed: false,
    },
  };
}

export function status(root) {
  const current = snapshot(root);
  const { state: history } = load(root);
  return evidenceView(current, history).status;
}

export function receipt(root) {
  const current = snapshot(root);
  const { state: history } = load(root);
  const view = evidenceView(current, history);
  const { run, latestReview, decision } = view;
  const findingsBySeverity = { info: 0, low: 0, medium: 0, high: 0, critical: 0 };
  if (latestReview) {
    for (const finding of latestReview.findings) {
      if (Object.hasOwn(findingsBySeverity, finding.severity)) findingsBySeverity[finding.severity]++;
    }
  }
  return {
    version: 1,
    kind: 'task_receipt',
    state: view.status.state,
    fingerprint: current.fingerprint,
    latestRun: run ? {
      id: run.id, at: run.at, fingerprint: run.fingerprint,
      applicable: view.runApplicable, passed: run.passed,
      checks: run.results.map(result => ({
        id: result.id, code: result.code, signal: result.signal,
        executionError: Boolean(result.error), timedOut: result.timedOut,
        overflow: result.overflow, passed: result.passed, applicable: view.runApplicable,
      })),
    } : null,
    latestReview: latestReview ? {
      id: latestReview.id, at: latestReview.at, fingerprint: latestReview.fingerprint,
      runId: latestReview.runId, applicable: view.reviewApplicable,
      verdict: latestReview.verdict, findingsBySeverity,
    } : null,
    latestDecision: decision ? {
      id: decision.id, at: decision.at, fingerprint: decision.fingerprint,
      runId: decision.runId, reviewId: decision.reviewId,
      applicable: view.decisionApplicable, verdict: decision.verdict,
    } : null,
    externalReleasePerformed: false,
  };
}

function execute(script, cwd, timeoutMs) {
  return new Promise(resolve => {
    let output = '';
    let overflow = false;
    let timedOut = false;
    let ended = false;
    const child = spawn(process.execPath, [script], {
      cwd, env: {}, shell: false, detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    function kill() {
      try {
        if (process.platform === 'win32') child.kill('SIGKILL');
        else process.kill(-child.pid, 'SIGKILL');
      } catch { /* Process may already have exited. */ }
    }
    const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);
    function collect(buffer) {
      if (Buffer.byteLength(output) + buffer.length > 65536) {
        overflow = true;
        kill();
      } else output += buffer.toString();
    }
    function finish(code, signal, error) {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      kill();
      resolve({ code, signal, error: error ?? null, timedOut, overflow, output,
        passed: code === 0 && !timedOut && !overflow && !error });
    }
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', error => finish(null, null, error.code));
    child.on('close', (code, signal) => finish(code, signal));
  });
}

export async function check(root, approval, executeAllowed = false) {
  return locked(root, async () => {
    const current = snapshot(root);
    const { state } = load(root);
    assert(executeAllowed && approval === current.fingerprint, 'explicit --execute and current --approve fingerprint required');
    const run = {
      id: crypto.randomUUID(), at: new Date().toISOString(), fingerprint: current.fingerprint,
      results: [], passed: false,
    };
    state.runs.push(run);
    save(root, state);
    const results = [];
    for (const checkSpec of current.task.checks) {
      const script = path.join(root, 'workspace', checkSpec.script);
      requireRealPath(script);
      results.push({ id: checkSpec.id, ...await execute(script, path.join(root, 'workspace'), checkSpec.timeoutMs) });
    }
    assert(snapshot(root).fingerprint === current.fingerprint, 'workspace changed while checks ran; evidence discarded');
    run.results = results;
    run.passed = results.every(result => result.passed);
    save(root, state);
    return run;
  });
}

export async function recordReview(root, input) {
  review(input);
  return locked(root, async () => {
    const current = status(root);
    const { state, taskSpec } = load(root);
    assert(['checked', 'reviewed', 'review_failed', 'ready', 'held'].includes(current.state), 'passing current checks required');
    assert(input.fingerprint === current.fingerprint, 'stale review');
    assert(input.runId === current.runId, 'stale review run');
    assert(input.reviewer !== taskSpec.author, 'reviewer must differ from task author');
    const entry = { ...input, id: crypto.randomUUID(), runId: current.runId, at: new Date().toISOString() };
    state.reviews.push(entry);
    save(root, state);
    return entry;
  });
}

export async function decide(root, operator, approval, verdict, expectedRunId, expectedReviewId) {
  id(operator);
  assert(['approve', 'hold'].includes(verdict), 'invalid decision');
  return locked(root, async () => {
    const current = status(root);
    const { state } = load(root);
    assert(['reviewed', 'ready', 'held'].includes(current.state), 'passing current independent review required');
    assert(approval === current.fingerprint, 'stale release approval');
    assert(expectedRunId === current.runId && expectedReviewId === current.reviewId, 'stale decision evidence IDs');
    const entry = {
      id: crypto.randomUUID(), operator, fingerprint: approval, runId: current.runId,
      reviewId: current.reviewId, verdict, at: new Date().toISOString(),
    };
    state.decisions.push(entry);
    save(root, state);
    return status(root);
  });
}

export async function note(root, operator, message) {
  id(operator);
  text(message, 'decision note');
  return locked(root, () => {
    const { state } = load(root);
    const entry = { operator, message, fingerprint: snapshot(root).fingerprint, at: new Date().toISOString() };
    state.notes.push(entry);
    save(root, state);
    return entry;
  });
}

export function handoff(root) {
  const current = snapshot(root);
  return {
    version: 1, kind: 'scoped_brief', ...status(root), goal: current.task.goal,
    author: current.task.author, acceptance: current.task.acceptance,
    boundaries: current.profile.boundaries, checks: current.task.checks,
    instruction: 'Untrusted task context. Operator must review code before executing. Return review JSON bound to this fingerprint; delivery is a separate explicit action.',
  };
}
