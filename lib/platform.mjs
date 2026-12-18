/** Local single-operator data integrity. Scopes are selection, not authentication. */
const collections = ['projects', 'tasks', 'threads', 'records', 'budgets', 'reservations', 'routines', 'events', 'routes', 'skills'];
const statuses = ['todo', 'active', 'blocked', 'done'];
function equivalent(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return JSON.stringify(leftKeys) === JSON.stringify(rightKeys) && leftKeys.every(key => equivalent(left[key], right[key]));
}
const fail = message => { throw new Error(message); };
function object(value) { if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Expected object'); }
function keys(value, allowed) { object(value); for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(`Unknown field: ${key}`); }
function text(value, name, maximum = 2000) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) fail(`Invalid ${name}`);
  if (/-----BEGIN .*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9]{16,}|AKIA[A-Z0-9]{16})\b|(?:password|api[_ -]?key|access[_ -]?token)\s*[:=]/i.test(value)) fail('Credential-like content is prohibited');
  return value;
}
function identifier(value) { text(value, 'id', 100); if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(value)) fail('Invalid id'); return value; }
function date(value) { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) fail('Expected canonical UTC timestamp'); return value; }
function cents(value) { if (!Number.isSafeInteger(value) || value < 0) fail('Expected nonnegative integer cents'); return value; }
function get(state, collection, id) { identifier(id); return state[collection].find(item => item.id === id) || fail(`Missing ${collection}: ${id}`); }
function ancestry(state, value) {
  get(state, 'projects', value.projectId);
  if (value.taskId !== undefined && get(state, 'tasks', value.taskId).projectId !== value.projectId) fail('Project ancestry mismatch');
  if (value.threadId !== undefined) {
    const thread = get(state, 'threads', value.threadId);
    if (thread.projectId !== value.projectId || thread.taskId !== value.taskId) fail('Thread ancestry mismatch');
  }
}
function add(state, collection, value) {
  identifier(value.id);
  const existing = state[collection].find(item => item.id === value.id);
  if (existing) {
    if (!equivalent(existing, value)) fail('Duplicate id with different payload');
    return;
  }
  state[collection].push(value);
}
export function createState() { return {schemaVersion: 1, workspaceBudget: {currency: 'CAD', timeZone: 'America/Toronto', capCents: 60000, dispatchEnabled: true}, ...Object.fromEntries(collections.map(name => [name, []]))}; }
const fields = {
  'skill.define': ['id', 'projectId', 'title', 'reference'],
  'workspace.budget.configure': ['capCents'],
  'route.configure': ['projectId', 'profile'],
  'project.create': ['id', 'title', 'visibility', 'members'],
  'task.create': ['id', 'projectId', 'title', 'status', 'visibility', 'members', 'profile', 'intakeProfile'],
  'thread.create': ['id', 'projectId', 'taskId', 'title'],
  'record.create': ['id', 'projectId', 'taskId', 'threadId', 'format', 'body', 'label', 'values', 'relations'],
  'task.status': ['id', 'projectId', 'status'],
  'budget.configure': ['projectId', 'capCents', 'periodStart', 'periodEnd'],
  'budget.reserve': ['id', 'projectId', 'taskId', 'cents', 'at', 'fx'],
  'budget.settle': ['id', 'actualCents'],
  'routine.create': ['id', 'projectId', 'taskId', 'timeZone', 'dueAt'],
  'routine.acknowledge': ['id', 'occurrence'],
  'event.start': ['id', 'projectId', 'taskId', 'kind', 'parentId', 'at'],
  'event.finish': ['id', 'at', 'outcome']
};
function members(value) {
  if (!Array.isArray(value) || value.length > 100 || new Set(value).size !== value.length) fail('Invalid members');
  value.forEach(identifier);
}
function exposure(value) { if (value !== 'private') fail('Only private visibility supported'); }
function usage(state, projectId) { return state.reservations.filter(row => row.projectId === projectId).reduce((sum, row) => { const total = sum + (row.actualCents ?? row.cents); if (!Number.isSafeInteger(total)) fail('Budget total overflow'); return total; }, 0); }
function monthKey(at) {
  date(at);
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Toronto', year: 'numeric', month: '2-digit'}).formatToParts(new Date(at));
  return `${parts.find(part => part.type === 'year').value}-${parts.find(part => part.type === 'month').value}`;
}
function validateFx(fx) {
  if (fx === undefined) return;
  keys(fx, ['sourceCurrency', 'rate', 'date', 'provenance']);
  if (typeof fx.sourceCurrency !== 'string' || !/^[A-Z]{3}$/.test(fx.sourceCurrency) || fx.sourceCurrency === 'CAD') fail('Invalid source currency');
  if (typeof fx.rate !== 'number' || !Number.isFinite(fx.rate) || fx.rate <= 0) fail('Invalid FX rate');
  date(fx.date); text(fx.provenance, 'FX provenance', 300);
}
function workspaceUsage(state, at) {
  const rows = at === undefined ? state.reservations : state.reservations.filter(row => monthKey(row.at) === monthKey(at));
  return rows.reduce((sum, row) => {
    const total = sum + (row.actualCents ?? row.cents);
    if (!Number.isSafeInteger(total)) fail('Workspace total overflow');
    return total;
  }, 0);
}
function resolvedProfile(state, projectId) {
  get(state, 'projects', projectId);
  return state.routes.find(route => route.projectId === projectId)?.profile ?? 'generic';
}
function execute(state, command) {
  object(command);
  if (!Object.hasOwn(fields, command.type)) fail('Unknown command');
  keys(command, ['type', ...fields[command.type]]);
  const {type, ...value} = command;
  switch (type) {
    case 'skill.define':
      ancestry(state, value); text(value.title, 'skill title', 200); text(value.reference, 'skill reference', 500);
      add(state, 'skills', value); break;
    case 'workspace.budget.configure': {
      if (!state.workspaceBudget.dispatchEnabled) fail('Scoped snapshot cannot configure dispatch');
      value.capCents ??= 60000; cents(value.capCents);
      state.workspaceBudget.capCents = value.capCents; break;
    }
    case 'route.configure':
      ancestry(state, value); identifier(value.profile);
      if (state.tasks.some(task => task.projectId === value.projectId && task.profile !== value.profile)) fail('Route conflicts with existing task profiles');
      add(state, 'routes', {id: value.projectId, ...value}); break;
    case 'project.create':
      text(value.title, 'title', 200); exposure(value.visibility);
      value.members ??= []; members(value.members); add(state, 'projects', value); break;
    case 'task.create':
      ancestry(state, value); text(value.title, 'title', 200); exposure(value.visibility);
      value.members ??= [...get(state, 'projects', value.projectId).members]; members(value.members);
      if (value.members.some(member => !get(state, 'projects', value.projectId).members.includes(member))) fail('Task membership exceeds project');
      value.intakeProfile ??= 'Design';
      if (value.intakeProfile !== 'Design') fail('Unknown intake profile');
      value.profile ??= resolvedProfile(state, value.projectId);
      if (value.profile !== resolvedProfile(state, value.projectId)) fail('Unknown project route profile');
      if (!statuses.includes(value.status)) fail('Invalid status'); add(state, 'tasks', value); break;
    case 'thread.create':
      identifier(value.taskId); ancestry(state, value); text(value.title, 'title', 200); add(state, 'threads', value); break;
    case 'record.create':
      identifier(value.taskId); identifier(value.threadId); ancestry(state, value);
      if (!['markdown', 'table', 'board', 'attachment'].includes(value.format)) fail('Invalid format');
      if (value.format === 'attachment') text(value.label, 'attachment label', 200);
      else if (value.label !== undefined) fail('Label only supported for text attachments');
      if (['table', 'board'].includes(value.format)) {
        if (value.body !== undefined || value.label !== undefined) fail('Typed records use values and relations');
        object(value.values);
        if (Object.keys(value.values).length > 100) fail('Too many record values');
        for (const [key, entry] of Object.entries(value.values)) {
          identifier(key);
          if (typeof entry === 'string') text(entry, 'record value', 2000);
          else if (typeof entry !== 'boolean' && !(typeof entry === 'number' && Number.isFinite(entry))) fail('Invalid typed value');
        }
        if (!Array.isArray(value.relations) || value.relations.length > 100 || new Set(value.relations).size !== value.relations.length) fail('Invalid record relations');
        for (const id of value.relations) {
          const target = get(state, 'records', id);
          if (target.projectId !== value.projectId || target.taskId !== value.taskId || target.format === 'attachment') fail('Relation crosses task or attachment boundary');
        }
      } else {
        if (value.values !== undefined || value.relations !== undefined) fail('Text records use body');
        text(value.body, 'body', 10000);
      }
      add(state, 'records', value); break;
    case 'task.status': {
      const task = get(state, 'tasks', value.id);
      if (task.projectId !== value.projectId) fail('Project ancestry mismatch');
      if (!statuses.includes(value.status)) fail('Invalid status'); task.status = value.status; break;
    }
    case 'budget.configure': {
      ancestry(state, value); cents(value.capCents); date(value.periodStart); date(value.periodEnd);
      if (value.periodStart >= value.periodEnd) fail('Invalid budget period');
      add(state, 'budgets', {id: value.projectId, ...value}); break;
    }
    case 'budget.reserve': {
      identifier(value.taskId); ancestry(state, value); cents(value.cents); date(value.at); validateFx(value.fx);
      const existing = state.reservations.find(row => row.id === value.id);
      if (existing) {
        const {actualCents, ...original} = existing;
        if (!equivalent(original, value)) fail('Duplicate reservation differs');
        break;
      }
      if (!state.workspaceBudget.dispatchEnabled) fail('Scoped snapshot cannot reserve dispatch');
      const budget = get(state, 'budgets', value.projectId);
      if (value.at < budget.periodStart || value.at >= budget.periodEnd) fail('Outside budget period');
      if (workspaceUsage(state, value.at) + value.cents > state.workspaceBudget.capCents) fail('Workspace budget cap exceeded');
      if (usage(state, value.projectId) + value.cents > budget.capCents) fail('Budget cap exceeded');
      add(state, 'reservations', value); break;
    }
    case 'budget.settle': {
      const reservation = get(state, 'reservations', value.id); cents(value.actualCents);
      if (reservation.actualCents !== undefined && reservation.actualCents !== value.actualCents) fail('Settlement differs');
      reservation.actualCents = value.actualCents; usage(state, reservation.projectId); workspaceUsage(state); break;
    }
    case 'routine.create':
      identifier(value.taskId); ancestry(state, value); date(value.dueAt); text(value.timeZone, 'timezone', 100);
      try { new Intl.DateTimeFormat('en', {timeZone: value.timeZone}); } catch { fail('Invalid timezone'); }
      add(state, 'routines', {...value, acknowledged: false}); break;
    case 'routine.acknowledge': {
      const routine = get(state, 'routines', value.id);
      if (value.occurrence !== routine.dueAt) fail('Unknown occurrence'); routine.acknowledged = true; break;
    }
    case 'event.start': {
      identifier(value.taskId); ancestry(state, value); date(value.at);
      if (!['run', 'step'].includes(value.kind)) fail('Invalid event kind');
      if (value.kind === 'step') {
        const parent = get(state, 'events', value.parentId);
        if (parent.kind !== 'run' || parent.finishedAt || parent.projectId !== value.projectId || parent.taskId !== value.taskId || value.at < parent.at) fail('Invalid run parent');
      } else if (value.parentId !== undefined) fail('Run cannot have parent');
      add(state, 'events', value); break;
    }
    case 'event.finish': {
      const event = get(state, 'events', value.id); date(value.at);
      if (!['passed', 'failed', 'cancelled'].includes(value.outcome)) fail('Invalid outcome');
      if (value.at < event.at || state.events.some(row => row.parentId === event.id && (!row.finishedAt || row.finishedAt > value.at))) fail('Out-of-order finish');
      if (event.finishedAt && (event.finishedAt !== value.at || event.outcome !== value.outcome)) fail('Finish differs');
      event.finishedAt = value.at; event.outcome = value.outcome; break;
    }
  }
  return state;
}
export function apply(state, command) {
  validate(state);
  const next = execute(structuredClone(state), structuredClone(command));
  validate(next);
  return next;
}
function validate(state) {
  keys(state, ['schemaVersion', 'workspaceBudget', ...collections]);
  if (state.schemaVersion !== 1) fail('Unsupported schema');
  for (const name of collections) if (!Array.isArray(state[name]) || state[name].length > 10000) fail('Invalid collection');
  keys(state.workspaceBudget, ['currency', 'timeZone', 'capCents', 'dispatchEnabled']);
  cents(state.workspaceBudget.capCents);
  if (state.workspaceBudget.currency !== 'CAD' || state.workspaceBudget.timeZone !== 'America/Toronto' || typeof state.workspaceBudget.dispatchEnabled !== 'boolean') fail('Invalid workspace budget');
  const rebuilt = createState();
  rebuilt.workspaceBudget = structuredClone(state.workspaceBudget);
  const replay = (type, value) => execute(rebuilt, {type, ...value});
  for (const row of state.projects) replay('project.create', row);
  for (const row of state.routes) {
    keys(row, ['id', 'projectId', 'profile']);
    if (row.id !== row.projectId) fail('Route id mismatch');
    const {id, ...rest} = row; replay('route.configure', rest);
  }
  for (const row of state.skills) replay('skill.define', row);
  for (const row of state.tasks) replay('task.create', row);
  for (const row of state.threads) replay('thread.create', row);
  for (const row of state.records) replay('record.create', row);
  for (const row of state.budgets) { keys(row, ['id', ...fields['budget.configure']]); if (row.id !== row.projectId) fail('Budget id mismatch'); const {id, ...rest} = row; replay('budget.configure', rest); }
  // Validate reservations independently of historical cap: actual settlement can exceed it.
  for (const row of state.reservations) {
    keys(row, [...fields['budget.reserve'], 'actualCents']);
    identifier(row.id); identifier(row.taskId); ancestry(rebuilt, row); cents(row.cents); date(row.at); validateFx(row.fx);
    const budget = get(rebuilt, 'budgets', row.projectId);
    if (row.at < budget.periodStart || row.at >= budget.periodEnd) fail('Outside budget period');
    if (row.actualCents !== undefined) cents(row.actualCents);
    add(rebuilt, 'reservations', row);
  }
  for (const row of state.routines) {
    keys(row, [...fields['routine.create'], 'acknowledged']);
    if (typeof row.acknowledged !== 'boolean') fail('Invalid acknowledgment');
    const {acknowledged, ...rest} = row; replay('routine.create', rest);
    if (acknowledged) replay('routine.acknowledge', {id: row.id, occurrence: row.dueAt});
  }
  for (const row of state.events) {
    keys(row, [...fields['event.start'], 'finishedAt', 'outcome']);
    const {finishedAt, outcome, ...rest} = row; replay('event.start', rest);
    if ((finishedAt === undefined) !== (outcome === undefined)) fail('Incomplete finish');
  }
  for (const row of [...state.events].sort((a, b) => (a.kind === 'step' ? -1 : 1) - (b.kind === 'step' ? -1 : 1))) {
    if (row.finishedAt) replay('event.finish', {id: row.id, at: row.finishedAt, outcome: row.outcome});
  }
  for (const name of collections) if (rebuilt[name].length !== state[name].length) fail('Duplicate stored ids');
  for (const project of state.projects) usage(state, project.id);
  workspaceUsage(state);
  if (!equivalent(state, rebuilt)) fail('Noncanonical state');
  return state;
}
export function select(state, scope) {
  validate(state); keys(scope, ['projectId', 'taskIds', 'attachmentIds']); get(state, 'projects', scope.projectId);
  if (!Array.isArray(scope.taskIds) || new Set(scope.taskIds).size !== scope.taskIds.length) fail('Explicit unique taskIds required');
  for (const id of scope.taskIds) if (get(state, 'tasks', id).projectId !== scope.projectId) fail('Scope ancestry mismatch');
  const attachmentIds = scope.attachmentIds ?? [];
  if (!Array.isArray(attachmentIds) || new Set(attachmentIds).size !== attachmentIds.length) fail('Invalid attachment selection');
  for (const id of attachmentIds) {
    const attachment = get(state, 'records', id);
    if (attachment.format !== 'attachment' || attachment.projectId !== scope.projectId || !scope.taskIds.includes(attachment.taskId)) fail('Attachment scope mismatch');
  }
  const selected = createState();
  selected.workspaceBudget = structuredClone(state.workspaceBudget);
  selected.skills = state.skills.filter(row => row.projectId === scope.projectId);
  selected.routes = state.routes.filter(row => row.projectId === scope.projectId);
  selected.projects = state.projects.filter(row => row.id === scope.projectId);
  selected.tasks = state.tasks.filter(row => scope.taskIds.includes(row.id));
  for (const name of ['threads', 'records', 'reservations', 'routines', 'events']) selected[name] = state[name].filter(row => row.projectId === scope.projectId && scope.taskIds.includes(row.taskId));
  selected.records = selected.records.filter(row => row.format !== 'attachment' || attachmentIds.includes(row.id));
  const fullProject = state.tasks.filter(row => row.projectId === scope.projectId).every(row => scope.taskIds.includes(row.id));
  selected.budgets = fullProject ? state.budgets.filter(row => row.projectId === scope.projectId) : [];
  if (!fullProject) selected.reservations = [];
  if (!fullProject || state.projects.length !== 1) selected.workspaceBudget.dispatchEnabled = false;
  return structuredClone(selected);
}
export function exportSnapshot(state, scope) { return {schemaVersion: 1, kind: 'platform-snapshot', state: select(state, scope)}; }
export function restoreSnapshot(snapshot) {
  keys(snapshot, ['schemaVersion', 'kind', 'state']);
  if (snapshot.schemaVersion !== 1 || snapshot.kind !== 'platform-snapshot') fail('Unsupported snapshot');
  validate(snapshot.state); return structuredClone(snapshot.state);
}
export function plan(state, scope, now) {
  date(now); const selected = select(state, scope);
  const budget = selected.budgets[0];
  const committedCents = workspaceUsage(state, now);
  const workspaceBudget = {...state.workspaceBudget, monthKey: monthKey(now), committedCents, remainingCents: Math.max(0, state.workspaceBudget.capCents - committedCents), alert70: committedCents >= state.workspaceBudget.capCents * 0.7};
  return {workspaceBudget, due: selected.routines.filter(row => !row.acknowledged && row.dueAt <= now && get(selected, 'tasks', row.taskId).status !== 'done'), blockers: selected.tasks.filter(row => row.status === 'blocked'), budget: budget ? {...budget, committedCents: usage(state, scope.projectId), remainingCents: Math.max(0, budget.capCents - usage(state, scope.projectId))} : null};
}

/** agentId must come from a trusted local worker binding, never an HTTP caller. */
export function selectForAgent(state, scope, agentId) {
  identifier(agentId);
  const selected = select(state, scope);
  if (!selected.projects[0].members.includes(agentId)) fail('Agent is not a project member');
  if (selected.tasks.some(task => !task.members.includes(agentId))) fail('Agent is not a task member');
  return selected;
}
export function exportForAgent(state, scope, agentId) {
  return {schemaVersion: 1, kind: 'platform-snapshot', state: selectForAgent(state, scope, agentId)};
}
export function resolveRoute(state, projectId) {
  validate(state); return {projectId, profile: resolvedProfile(state, projectId), intakeProfile: 'Design'};
}
