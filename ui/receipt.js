// Version 1 of the CLI receipt is intentionally narrow. Reject broader inputs
// before constructing any display records, including handoffs and raw history.
export const MAX_RECEIPT_BYTES = 128 * 1024;
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const recordId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fingerprint = /^[0-9a-f]{64}$/;
const severityLevels = ['info', 'low', 'medium', 'high', 'critical'];

function requireValue(condition, reason) {
  if (!condition) throw new Error(reason);
}
function fields(value, keys, label) {
  requireValue(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)),
  label + ' has missing or unexpected fields.');
}
function matches(value, pattern) {
  return typeof value === 'string' && pattern.test(value);
}
function common(record, extraFields, label) {
  fields(record, ['id', 'at', 'fingerprint', 'applicable', ...extraFields], label);
  requireValue(matches(record.id, recordId) && matches(record.fingerprint, fingerprint),
    label + ' has an invalid ID or fingerprint.');
  const time = new Date(record.at);
  requireValue(typeof record.at === 'string' && Number.isFinite(time.valueOf())
    && time.toISOString() === record.at, label + ' has an invalid UTC timestamp.');
  requireValue(typeof record.applicable === 'boolean', label + ' needs an applicability flag.');
}
function validateRun(run) {
  common(run, ['passed', 'checks'], 'Run');
  requireValue(Array.isArray(run.checks) && run.checks.length <= 8, 'Invalid check list.');
  const seenCheckIds = new Set();
  for (const check of run.checks) {
    fields(check, ['id','code','signal','executionError','timedOut','overflow','passed','applicable'], 'Check');
    requireValue(matches(check.id, identifier) && (check.code === null || Number.isSafeInteger(check.code))
      && (check.signal === null || matches(check.signal, /^SIG[A-Z0-9]{1,16}$/)), 'Invalid check result.');
    requireValue(!seenCheckIds.has(check.id), 'Duplicate check ID.');
    seenCheckIds.add(check.id);
    requireValue(['executionError','timedOut','overflow','passed'].every(key => typeof check[key] === 'boolean')
      && check.applicable === run.applicable, 'Invalid check flags.');
    requireValue(check.passed === (check.code === 0 && !check.executionError && !check.timedOut && !check.overflow),
      'Check outcome conflicts with its flags.');
  }
  requireValue(run.passed === (run.checks.length > 0 && run.checks.every(check => check.passed)),
    'Run outcome conflicts with its checks.');
}
function validateReview(review) {
  common(review, ['runId', 'verdict', 'findingsBySeverity'], 'Review');
  requireValue(matches(review.runId, recordId) && ['pass','fail'].includes(review.verdict), 'Invalid review.');
  fields(review.findingsBySeverity, severityLevels, 'Review counts');
  requireValue(Object.values(review.findingsBySeverity).every(n => Number.isSafeInteger(n) && n >= 0),
    'Invalid severity count.');
  requireValue(severityLevels.reduce((sum, level) => sum + review.findingsBySeverity[level], 0) <= 32,
    'Review exceeds the findings limit.');
  requireValue(review.verdict === 'fail' || !(review.findingsBySeverity.high || review.findingsBySeverity.critical),
    'Passing review contains a blocking finding.');
}
function validateDecision(decision) {
  common(decision, ['runId', 'reviewId', 'verdict'], 'Decision');
  requireValue(matches(decision.runId, recordId) && matches(decision.reviewId, recordId)
    && ['approve','hold'].includes(decision.verdict), 'Invalid decision.');
}

export function parseReceipt(input) {
  requireValue(typeof input === 'string' && input.length <= MAX_RECEIPT_BYTES
    && new TextEncoder().encode(input).length <= MAX_RECEIPT_BYTES, 'Receipt exceeds 128 KiB.');
  let receipt;
  try { receipt = JSON.parse(input); }
  catch { throw new Error('File does not contain valid JSON.'); }
  fields(receipt, ['version','kind','state','fingerprint','latestRun','latestReview','latestDecision','externalReleasePerformed'], 'Receipt');
  requireValue(receipt.version === 1 && receipt.kind === 'task_receipt'
    && receipt.externalReleasePerformed === false && matches(receipt.fingerprint, fingerprint),
    'Expected a version 1 local task receipt.');
  const {latestRun: run, latestReview: review, latestDecision: decision} = receipt;
  let expectedState = 'draft';
  if (run !== null) {
    validateRun(run);
    requireValue(run.applicable === (run.fingerprint === receipt.fingerprint), 'Run applicability conflict.');
    expectedState = !run.applicable ? 'stale' : run.passed ? 'checked' : 'checks_failed';
  }
  if (review !== null) {
    validateReview(review);
    requireValue(run && review.applicable === (run.applicable && run.passed && review.runId === run.id
      && review.fingerprint === receipt.fingerprint), 'Review applicability conflict.');
    if (review.applicable) expectedState = review.verdict === 'pass' ? 'reviewed' : 'review_failed';
  }
  if (decision !== null) {
    validateDecision(decision);
    requireValue(review && decision.applicable === (review.applicable && review.verdict === 'pass'
      && decision.reviewId === review.id && decision.runId === run.id && decision.fingerprint === receipt.fingerprint),
    'Decision applicability conflict.');
    if (decision.applicable) expectedState = decision.verdict === 'approve' ? 'ready' : 'held';
  }
  requireValue(receipt.state === expectedState, 'Task state conflicts with the evidence.');
  return receipt;
}

export function receiptEvents(receipt) {
  const events = [];
  function append(record, role, label, outcome, details) {
    events.push({id: record.id, at: record.at, role, label, outcome, applicable: record.applicable,
      details: [['Record ID', record.id], ['Fingerprint', record.fingerprint], ...details]});
  }
  const {latestRun: run, latestReview: review, latestDecision: decision} = receipt;
  if (run) {
    const checks = run.checks.map(check => {
      const flags = [check.signal, check.executionError && 'execution error', check.timedOut && 'timeout',
        check.overflow && 'output limit'].filter(Boolean);
      return [check.id, [check.passed ? 'Passed' : 'Failed', 'exit ' + (check.code ?? 'unavailable'), ...flags].join(' · ')];
    });
    if (!checks.length) checks.push(['Checks', 'No completed checks']);
    append(run, 'check', 'Mechanical checks', run.passed ? 'pass' : 'fail', checks);
  }
  if (review) append(review, 'review', 'Independent review', review.verdict,
    [['Run ID', review.runId], ...severityLevels.map(level => [level, String(review.findingsBySeverity[level])])]);
  if (decision) append(decision, 'decision', 'Local decision', decision.verdict,
    [['Run ID', decision.runId], ['Review ID', decision.reviewId]]);
  return events.sort((a,b) => a.at.localeCompare(b.at));
}
