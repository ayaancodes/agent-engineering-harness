import test from 'node:test';
import assert from 'node:assert/strict';
import {createState, apply, select, exportSnapshot, restoreSnapshot, plan, selectForAgent, exportForAgent, resolveRoute} from '../lib/platform.mjs';
const start = '2026-12-01T00:00:00.000Z';
const end = '2027-01-01T00:00:00.000Z';
const later = '2026-12-02T00:00:00.000Z';
function fixture() {
  let state = createState();
  for (const id of ['p1', 'p2']) {
    state = apply(state, {type:'project.create', id, title:'Synthetic project', visibility:'private'});
    state = apply(state, {type:'task.create', id:`t${id}`, projectId:id, title:'Synthetic task', status:'todo', visibility:'private'});
    state = apply(state, {type:'thread.create', id:`h${id}`, projectId:id, taskId:`t${id}`, title:'Handoff'});
  }
  return state;
}
const scope = {projectId:'p1', taskIds:['tp1']};
function budget(state = fixture()) { return apply(state, {type:'budget.configure', projectId:'p1', capCents:100, periodStart:start, periodEnd:end}); }
const reservation = {type:'budget.reserve', id:'reservation', projectId:'p1', taskId:'tp1', cents:80, at:start};
test('selection is explicit and ancestry fails closed without mutating input', () => {
  const state = fixture(); const before = JSON.stringify(state);
  assert.throws(() => select(state, {projectId:'p1'}));
  assert.throws(() => select(state, {projectId:'p1', taskIds:['tp2']}));
  assert.throws(() => apply(state, {type:'thread.create', id:'bad', projectId:'p1', taskId:'tp2', title:'bad'}));
  assert.equal(JSON.stringify(state), before);
  const selected = select(state, scope);
  assert.deepEqual(selected.projects.map(row => row.id), ['p1']);
  assert.deepEqual(selected.tasks.map(row => row.id), ['tp1']);
  selected.projects[0].title = 'Changed'; assert.notEqual(state.projects[0].title, 'Changed');
});
test('private only, bounded input, unknown fields and credential-like input rejected', () => {
  const state = fixture();
  assert.throws(() => apply(state, {type:'project.create', id:'x', title:'Public', visibility:'public'}));
  for (const body of ['api_key=secret', '-----BEGIN RSA PRIVATE KEY-----', 'a'.repeat(10001)]) assert.throws(() => apply(state, {type:'record.create', id:'r', projectId:'p1', taskId:'tp1', threadId:'hp1', format:'markdown', body}));
  assert.throws(() => apply(state, {type:'task.status', id:'tp1', projectId:'p1', status:'done', secret:'bad'}));
});
test('budget reservations and settlements are idempotent and cap remains enforced', () => {
  let state = apply(budget(), reservation);
  assert.deepEqual(apply(state, reservation), state);
  assert.throws(() => apply(state, {...reservation, cents:81}));
  assert.throws(() => apply(state, {...reservation, id:'second', cents:21}));
  state = apply(state, {type:'budget.settle', id:'reservation', actualCents:120});
  assert.deepEqual(apply(state, {type:'budget.settle', id:'reservation', actualCents:120}), state);
  assert.deepEqual(apply(state, reservation), state);
  assert.throws(() => apply(state, {type:'budget.settle', id:'reservation', actualCents:90}));
  assert.throws(() => apply(state, {...reservation, id:'second', cents:0}));
  assert.equal(plan(state, scope, later).budget.committedCents, 120);
  assert.deepEqual(restoreSnapshot(exportSnapshot(state, scope)), select(state, scope));
});
test('budget rejects fractional, unsafe and out-of-period amounts', () => {
  for (const cents of [-1, 1.1, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => apply(budget(), {...reservation, cents}));
  assert.throws(() => apply(budget(), {...reservation, at:end}));
  assert.throws(() => apply(budget(), {...reservation, at:'2026-12-01'}));
});
test('due planning is read only, timezone validated, acknowledgment deduplicates', () => {
  let state = fixture();
  const routine = {type:'routine.create', id:'daily', projectId:'p1', taskId:'tp1', timeZone:'America/Toronto', dueAt:later};
  assert.throws(() => apply(state, {...routine, timeZone:'Invalid/Zone'}));
  state = apply(state, routine); const before = JSON.stringify(state);
  assert.equal(plan(state, scope, start).due.length, 0);
  assert.equal(plan(state, scope, later).due.length, 1);
  assert.equal(JSON.stringify(state), before);
  assert.throws(() => apply(state, {type:'routine.acknowledge', id:'daily', occurrence:start}));
  state = apply(state, {type:'routine.acknowledge', id:'daily', occurrence:later});
  assert.deepEqual(apply(state, {type:'routine.acknowledge', id:'daily', occurrence:later}), state);
  assert.equal(plan(state, scope, later).due.length, 0);
});
test('event trace rejects orphan steps, cross-task parents and out-of-order finishes', () => {
  let state = fixture();
  const step = {type:'event.start', id:'step', projectId:'p1', taskId:'tp1', kind:'step', parentId:'run', at:start};
  assert.throws(() => apply(state, step));
  state = apply(state, {type:'event.start', id:'run', projectId:'p1', taskId:'tp1', kind:'run', at:start});
  assert.throws(() => apply(state, {...step, projectId:'p2', taskId:'tp2'}));
  state = apply(state, step);
  assert.throws(() => apply(state, {type:'event.finish', id:'run', at:later, outcome:'passed'}));
  state = apply(state, {type:'event.finish', id:'step', at:later, outcome:'passed'});
  assert.throws(() => apply(state, {type:'event.finish', id:'run', at:start, outcome:'passed'}));
  state = apply(state, {type:'event.finish', id:'run', at:later, outcome:'passed'});
  assert.throws(() => apply(state, {...step, id:'late'}));
  assert.deepEqual(restoreSnapshot(exportSnapshot(state, scope)), select(state, scope));
});
test('fresh restore validates schema, duplicates, ancestry and extra data', () => {
  const snapshot = exportSnapshot(fixture(), scope);
  assert.deepEqual(restoreSnapshot(JSON.parse(JSON.stringify(snapshot))), snapshot.state);
  for (const mutate of [s => s.schemaVersion = 2, s => s.state.tasks[0].projectId = 'absent', s => s.state.tasks.push({...s.state.tasks[0]}), s => s.credentials = 'secret', s => s.state.projects[0].secret = 'x']) {
    const invalid = structuredClone(snapshot); mutate(invalid); assert.throws(() => restoreSnapshot(invalid));
  }
});
test('partial task export omits shared budget to avoid restored cap bypass or cost leakage', () => {
  let state = apply(budget(), reservation);
  state = apply(state, {type:'task.create', id:'other', projectId:'p1', title:'Other task', status:'todo', visibility:'private'});
  const exported = exportSnapshot(state, scope);
  assert.equal(exported.state.budgets.length, 0);
  assert.equal(exported.state.reservations.length, 0);
  assert.throws(() => apply(restoreSnapshot(exported), {...reservation, id:'new'}));
});
test('attachments are explicit bounded text and never read from filesystem', () => {
  let state = fixture();
  state = apply(state, {type:'record.create', id:'attachment', projectId:'p1', taskId:'tp1', threadId:'hp1', format:'attachment', label:'Notes.txt', body:'Synthetic notes'});
  assert.equal(exportSnapshot(state, scope).state.records.length, 0);
  assert.equal(exportSnapshot(state, {...scope, attachmentIds:['attachment']}).state.records.length, 1);
  assert.throws(() => select(state, {projectId:'p2', taskIds:['tp2'], attachmentIds:['attachment']}));
  assert.throws(() => apply(state, {type:'record.create', id:'file', projectId:'p1', taskId:'tp1', threadId:'hp1', format:'attachment', label:'File', body:'text', path:'/tmp/file'}));
});
test('membership inherits task from project and cannot exceed project bounds', () => {
  let state = apply(createState(), {type:'project.create', id:'p', title:'Project', visibility:'private', members:['operator']});
  state = apply(state, {type:'task.create', id:'t', projectId:'p', title:'Task', status:'todo', visibility:'private'});
  assert.deepEqual(state.tasks[0].members, ['operator']);
  assert.throws(() => apply(state, {type:'task.create', id:'other', projectId:'p', title:'Task', status:'todo', visibility:'private', members:['outsider']}));
  const snapshot = exportSnapshot(state, {projectId:'p', taskIds:['t']});
  snapshot.state.tasks[0].members = ['outsider'];
  assert.throws(() => restoreSnapshot(snapshot));
});
test('commands do not retain mutable aliases and idempotency ignores object key order', () => {
  const command = {type:'project.create', id:'p', title:'Project', visibility:'private', members:['operator']};
  const state = apply(createState(), command);
  command.members.push('changed');
  assert.deepEqual(state.projects[0].members, ['operator']);
  assert.deepEqual(apply(state, {type:'project.create', members:['operator'], visibility:'private', title:'Project', id:'p'}), state);
});
test('trusted agent projection rejects unknown and excluded agents including same-project tasks', () => {
  let state = apply(createState(), {type:'project.create', id:'p', title:'Project', visibility:'private', members:['worker', 'other']});
  for (const id of ['open', 'closed']) state = apply(state, {type:'task.create', id, projectId:'p', title:'Task', status:'todo', visibility:'private', members:id === 'open' ? ['worker'] : ['other']});
  assert.throws(() => selectForAgent(state, {projectId:'p', taskIds:['open']}, 'unknown'));
  assert.throws(() => exportForAgent(state, {projectId:'p', taskIds:['open', 'closed']}, 'worker'));
  assert.equal(selectForAgent(state, {projectId:'p', taskIds:['open']}, 'worker').tasks.length, 1);
});
function monthlyFixture() {
  let state = fixture();
  for (const projectId of ['p1', 'p2']) state = apply(state, {type:'budget.configure', projectId, capCents:200000, periodStart:'2026-01-01T00:00:00.000Z', periodEnd:'2027-01-01T00:00:00.000Z'});
  return state;
}
test('shared workspace CAD cap crosses projects, alerts at 70%, settles actual overage faithfully', () => {
  let state = apply(monthlyFixture(), {...reservation, cents:42000});
  assert.equal(plan(state, scope, start).workspaceBudget.alert70, true);
  assert.throws(() => apply(state, {...reservation, id:'second', projectId:'p2', taskId:'tp2', cents:18001}));
  state = apply(state, {...reservation, id:'second', projectId:'p2', taskId:'tp2', cents:18000});
  state = apply(state, {type:'budget.settle', id:'second', actualCents:20000});
  assert.equal(plan(state, scope, start).workspaceBudget.committedCents, 62000);
  assert.throws(() => apply(state, {...reservation, id:'third', cents:1}));
  assert.throws(() => apply(restoreSnapshot(exportSnapshot(state, scope)), {...reservation, id:'restored', cents:1}));
});
test('Toronto month boundary accounts for winter offset and DST summer offset', () => {
  for (const [before, after] of [['2026-02-01T04:59:59.000Z', '2026-02-01T05:00:00.000Z'], ['2026-04-01T03:59:59.000Z', '2026-04-01T04:00:00.000Z']]) {
    let state = apply(monthlyFixture(), {...reservation, cents:60000, at:before});
    assert.throws(() => apply(state, {...reservation, id:'same-month', cents:1, at:before}));
    state = apply(state, {...reservation, id:'new-month', cents:60000, at:after});
    assert.equal(plan(state, scope, after).workspaceBudget.committedCents, 60000);
  }
});
test('foreign currency accounting requires valid operator provenance when specified', () => {
  const fx = {sourceCurrency:'USD', rate:1.4, date:start, provenance:'Operator supplied reference'};
  const state = apply(monthlyFixture(), {...reservation, fx});
  assert.deepEqual(state.reservations[0].fx, fx);
  assert.throws(() => apply(monthlyFixture(), {...reservation, fx:{...fx, provenance:undefined}}));
  assert.throws(() => apply(monthlyFixture(), {...reservation, fx:{...fx, rate:NaN}}));
});
test('typed records validate primitives and reject cross-task relations on command and restore', () => {
  let state = fixture();
  const record = {type:'record.create', id:'row', projectId:'p1', taskId:'tp1', threadId:'hp1', format:'table', values:{label:'Synthetic', count:2, checked:true}, relations:[]};
  state = apply(state, record);
  state = apply(state, {...record, id:'board', format:'board', relations:['row']});
  assert.throws(() => apply(state, {...record, id:'bad', values:{nested:{bad:true}}}));
  assert.throws(() => apply(state, {...record, id:'bad', projectId:'p2', taskId:'tp2', threadId:'hp2', relations:['row']}));
  const snapshot = exportSnapshot(state, scope); snapshot.state.records[1].relations = ['missing'];
  assert.throws(() => restoreSnapshot(snapshot));
});
test('routing resolves Design intake and configured owner with portable skill definitions', () => {
  let state = apply(createState(), {type:'project.create', id:'p', title:'Project', visibility:'private'});
  state = apply(state, {type:'route.configure', projectId:'p', profile:'owner'});
  state = apply(state, {type:'skill.define', id:'design-guide', projectId:'p', title:'Design guide', reference:'https://example.com/guide#v1'});
  state = apply(state, {type:'task.create', id:'t', projectId:'p', title:'Task', status:'todo', visibility:'private'});
  assert.deepEqual(resolveRoute(state, 'p'), {projectId:'p', profile:'owner', intakeProfile:'Design'});
  assert.equal(state.tasks[0].profile, 'owner');
  assert.equal(state.tasks[0].intakeProfile, 'Design');
  assert.throws(() => apply(state, {type:'task.create', id:'bad', projectId:'p', title:'Task', status:'todo', visibility:'private', profile:'unknown'}));
  assert.equal(restoreSnapshot(exportSnapshot(state, {projectId:'p', taskIds:['t']})).skills.length, 1);
});
