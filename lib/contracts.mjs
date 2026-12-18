export function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function object(value, keys, label) {
  assert(value && typeof value === 'object' && !Array.isArray(value), `${label}: expected object`);
  const validKeys = Object.keys(value).every(key => keys.includes(key));
  assert(validKeys && keys.every(key => Object.hasOwn(value, key)), `${label}: unexpected or missing fields`);
}

export function text(value, label) {
  assert(typeof value === 'string' && value.trim().length > 0 && value.length <= 4000,
    `${label}: expected nonempty string <=4000 characters`);
}

export function id(value) {
  assert(typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value), 'invalid identity');
}

export function list(value, label) {
  assert(Array.isArray(value) && value.length > 0 && value.length <= 32, `${label}: expected 1..32 entries`);
  value.forEach(entry => text(entry, label));
}

export function task(value) {
  object(value, ['version', 'id', 'goal', 'author', 'acceptance', 'checks'], 'task');
  assert(value.version === 1, 'unsupported task version');
  id(value.id);
  id(value.author);
  text(value.goal, 'goal');
  list(value.acceptance, 'acceptance');
  assert(Array.isArray(value.checks) && value.checks.length > 0 && value.checks.length <= 8, 'expected 1..8 checks');
  const checkIds = new Set();
  for (const check of value.checks) {
    object(check, ['id', 'script', 'timeoutMs'], 'check');
    id(check.id);
    assert(!checkIds.has(check.id), 'duplicate check id');
    checkIds.add(check.id);
    assert(typeof check.script === 'string' && /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.mjs$/.test(check.script),
      'check script must be a relative .mjs path');
    assert(Number.isInteger(check.timeoutMs) && check.timeoutMs >= 50 && check.timeoutMs <= 30000,
      'timeout must be 50..30000 ms');
  }
  return value;
}

export function profile(value) {
  object(value, ['version', 'id', 'boundaries'], 'profile');
  assert(value.version === 1, 'unsupported profile version');
  id(value.id);
  list(value.boundaries, 'boundaries');
  return value;
}

export function review(value) {
  object(value, ['version', 'fingerprint', 'runId', 'reviewer', 'verdict', 'scope', 'findings'], 'review');
  assert(value.version === 1, 'unsupported review version');
  assert(/^[a-f0-9]{64}$/.test(value.fingerprint), 'invalid fingerprint');
  assert(typeof value.runId === 'string' && /^[a-f0-9-]{36}$/.test(value.runId), 'invalid review runId');
  id(value.reviewer);
  assert(['pass', 'fail'].includes(value.verdict), 'invalid review verdict');
  list(value.scope, 'review scope');
  assert(['correctness', 'scope', 'security'].every(key => value.scope.includes(key)),
    'review must cover correctness, scope, security');
  assert(Array.isArray(value.findings) && value.findings.length <= 32, 'invalid findings');
  for (const finding of value.findings) {
    object(finding, ['severity', 'text'], 'finding');
    assert(['info', 'low', 'medium', 'high', 'critical'].includes(finding.severity), 'invalid severity');
    text(finding.text, 'finding');
  }
  const blocking = value.findings.some(finding => ['high', 'critical'].includes(finding.severity));
  assert(value.verdict !== 'pass' || !blocking, 'high/critical findings block pass');
  return value;
}
