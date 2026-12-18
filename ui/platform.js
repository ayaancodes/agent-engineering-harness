/** @typedef {{id:string,members?:string[],profile?:string,intakeProfile?:string,title?:string,projectId?:string,taskId?:string,threadId?:string,status?:string,body?:string,values?:Record<string,string|number|boolean>,relations?:string[],format?:string,capCents?:number,cents?:number,actualCents?:number,periodStart?:string,periodEnd?:string,dueAt?:string,timeZone?:string,kind?:string,at?:string,finishedAt?:string,outcome?:string}} Row */
/** @typedef {{projects:Row[],tasks:Row[],threads:Row[],records:Row[],reservations:Row[],budgets:Row[],routines:Row[],events:Row[]}} State */
/** @param {string} id */
function element(id) {
  const node = document.getElementById(id);
  if (!(node instanceof HTMLElement)) throw new Error(`Missing control: ${id}`);
  return node;
}
/** @param {string} id */
function input(id) {
  const node = element(id);
  if (!(node instanceof HTMLInputElement)) throw new Error(`Missing input: ${id}`);
  return node;
}
/** @param {string} id */
function select(id) {
  const node = element(id);
  if (!(node instanceof HTMLSelectElement)) throw new Error(`Missing select: ${id}`);
  return node;
}
/** @param {string} id */
function button(id) {
  const node = element(id);
  if (!(node instanceof HTMLButtonElement)) throw new Error(`Missing button: ${id}`);
  return node;
}
/** @template {keyof HTMLElementTagNameMap} T @param {T} tag @param {string} [text] @param {string} [className] @returns {HTMLElementTagNameMap[T]} */
function node(tag, text = '', className = '') {
  const created = document.createElement(tag);
  created.textContent = text;
  created.className = className;
  return created;
}
const projectSelect = select('project');
const statuses = ['todo', 'active', 'blocked', 'done'];
const labels = {todo: 'To do', active: 'In progress', blocked: 'Blocked', done: 'Done'};
/** @type {State} */
let state = {projects: [], tasks: [], threads: [], records: [], reservations: [], budgets: [], routines: [], events: []};
let selectedTaskId = '';
let tableView = false;
let generation = 0;
let busy = false;
/** @type {unknown} */
let checkpoint = null;
let fileGeneration = 0;
/** @param {unknown} error */
function errorText(error) { return error instanceof Error ? error.message : String(error); }
/** @param {string} message @param {boolean} [error] */
function notice(message, error = false) {
  element('notice').textContent = message;
  element('notice').classList.toggle('error', error);
}
/** @param {string} path @param {unknown} [payload] */
async function request(path, payload) {
  const response = await fetch(path, payload === undefined ? {cache: 'no-store'} : {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}). Refresh and retry.`);
  return result;
}
/** @param {() => Promise<void>} action */
async function perform(action) {
  if (busy) return;
  busy = true;
  notice('Working…');
  projectSelect.disabled = true;
  for (const control of document.querySelectorAll('button')) control.disabled = true;
  try { await action(); } catch (error) { notice(errorText(error), true); }
  finally {
    busy = false;
    projectSelect.disabled = false;
    for (const control of document.querySelectorAll('button')) control.disabled = false;
    button('restore').disabled = checkpoint === null;
    button('export').disabled = !projectSelect.value;
  }
}
/** @param {string} prefix */
function identifier(prefix) { return `${prefix}-${crypto.randomUUID()}`; }
function currentProject() {
  if (!projectSelect.value) throw new Error('Create or select a project first.');
  return projectSelect.value;
}
/** @param {object} command */
async function command(command) { await request('/api/command', command); }
/** @param {string} [preferred] */
async function loadProjects(preferred = projectSelect.value) {
  /** @type {Row[]} */
  const projects = await request('/api/projects');
  projectSelect.replaceChildren();
  for (const project of projects) {
    const option = node('option', project.title || project.id);
    option.value = project.id;
    projectSelect.append(option);
  }
  if (!projects.length) projectSelect.append(node('option', 'No projects yet'));
  if (!projects.length) projectSelect.value = '';
  else if (projects.some(project => project.id === preferred)) projectSelect.value = preferred;
  await refresh();
}
async function refresh() {
  const turn = ++generation;
  const projectId = projectSelect.value;
  if (!projectId || projectId === 'No projects yet') {
    projectSelect.value = '';
    state = {projects: [], tasks: [], threads: [], records: [], reservations: [], budgets: [], routines: [], events: []};
    selectedTaskId = '';
    render();
    renderPlan({due: [], blockers: [], budget: null});
    return;
  }
  const query = `?projectId=${encodeURIComponent(projectId)}`;
  const [nextState, plan] = await Promise.all([request('/api/state' + query), request('/api/plan' + query)]);
  if (turn !== generation) return;
  state = nextState;
  if (!state.tasks.some(task => task.id === selectedTaskId)) selectedTaskId = '';
  render();
  renderPlan(plan);
}
/** @param {Row} task */
function taskButton(task) {
  const control = node('button', task.title || task.id, tableView ? 'task-name' : 'task-card');
  control.type = 'button';
  control.dataset.taskId = task.id;
  control.classList.toggle('selected', task.id === selectedTaskId);
  control.setAttribute('aria-pressed', String(task.id === selectedTaskId));
  if (!tableView) control.append(node('span', labels[task.status] || task.status || 'Unknown', `badge ${task.status}`));
  control.addEventListener('click', () => { selectedTaskId = task.id; renderTasks(); renderDetail(); });
  return control;
}
function renderTasks() {
  const container = element('tasks');
  const filtered = state.tasks.filter(task => select('status-filter').value === 'all' || task.status === select('status-filter').value);
  container.replaceChildren();
  container.className = tableView ? 'table-wrap' : 'task-board';
  if (!filtered.length) { container.append(node('p', 'No tasks in this view. Add a task or change the status filter.', 'empty')); return; }
  if (tableView) {
    const table = node('table', '', 'task-table');
    const head = node('thead');
    const headings = node('tr');
    headings.append(node('th', 'Task'), node('th', 'State'));
    head.append(headings);
    const body = node('tbody');
    for (const task of filtered) {
      const row = node('tr');
      const title = node('td');
      title.append(taskButton(task));
      row.append(title, node('td', labels[task.status] || task.status || 'Unknown'));
      body.append(row);
    }
    table.append(head, body); container.append(table);
  } else {
    for (const status of statuses) {
      const tasks = filtered.filter(task => task.status === status);
      if (select('status-filter').value !== 'all' && !tasks.length) continue;
      const column = node('div', '', 'task-column');
      column.append(node('h3', `${labels[status]} · ${tasks.length}`, 'column-title'));
      for (const task of tasks) column.append(taskButton(task));
      if (!tasks.length) column.append(node('p', 'No tasks', 'empty'));
      container.append(column);
    }
  }
}
function renderDetail() {
  const container = element('task-detail');
  container.replaceChildren();
  const task = state.tasks.find(row => row.id === selectedTaskId);
  element('record-form').hidden = !task;
  if (!task) { container.append(node('p', 'Select a task to inspect its durable context.', 'empty')); return; }
  container.append(node('h3', task.title || task.id, 'detail-title'), node('p', task.id, 'metadata'));
  container.append(node('p', `Intake: ${task.intakeProfile || 'Design'} → Owner profile: ${task.profile || 'generic'}. Routing metadata only; no dispatch.`, 'metadata'));
  const statusLabel = node('label', 'Task state ');
  const statusSelect = node('select');
  statusSelect.id = 'task-status';
  for (const status of statuses) { const option = node('option', labels[status]); option.value = status; statusSelect.append(option); }
  statusSelect.value = task.status || 'todo';
  statusSelect.addEventListener('change', () => perform(async () => {
    const status = statusSelect.value;
    try { await command({type: 'task.status', id: task.id, projectId: task.projectId, status}); await refresh(); notice('Task state saved.'); }
    catch (error) { statusSelect.value = task.status || 'todo'; throw error; }
  }));
  statusLabel.append(statusSelect); container.append(statusLabel);
  const threads = state.threads.filter(row => row.taskId === task.id);
  if (!threads.length) container.append(node('p', 'No thread yet. Saving a record creates a task handoff thread.', 'empty'));
  for (const thread of threads) {
    container.append(node('h4', thread.title || thread.id));
    const records = state.records.filter(row => row.threadId === thread.id);
    if (!records.length) container.append(node('p', 'No records in this thread.', 'empty'));
    for (const record of records) {
      const article = node('article', '', 'record');
      article.append(node('p', `${record.format} · ${record.id}`, 'metadata'));
      if (record.body) article.append(node('pre', record.body));
      if (record.values) {
        const table = node('table', '', 'task-table');
        const headings = node('tr'); headings.append(node('th', 'Field'), node('th', 'Value'), node('th', 'Type'));
        const head = node('thead'); head.append(headings); table.append(head);
        const body = node('tbody');
        for (const [key, value] of Object.entries(record.values)) {
          const row = node('tr'); row.append(node('td', key), node('td', String(value)), node('td', typeof value)); body.append(row);
        }
        table.append(body); article.append(table);
        const relations = record.relations || [];
        article.append(node('p', relations.length
          ? `Related records in this task: ${relations.join(', ')}`
          : 'Related records: none.', 'metadata'));
      }
      container.append(article);
    }
  }
}
/** @param {{due:Row[],blockers:Row[],budget:({capCents:number,committedCents:number,remainingCents:number}|null),workspaceBudget?:{currency:string,timeZone:string,capCents:number,dispatchEnabled:boolean,monthKey:string,committedCents:number,remainingCents:number,alert70:boolean}}} plan */
function renderPlan(plan) {
  const shared = element('workspace-budget'); shared.replaceChildren();
  if (plan.workspaceBudget) {
    const budget = plan.workspaceBudget;
    shared.append(node('h3', 'Shared workspace cap'));
    shared.append(node('p', `${budget.currency} ${(budget.committedCents / 100).toFixed(2)} committed / ${(budget.capCents / 100).toFixed(2)} cap`, 'ledger-row'));
    shared.append(node('p', `${budget.monthKey} · ${budget.timeZone} · ${(budget.remainingCents / 100).toFixed(2)} remaining`, 'metadata'));
    if (budget.alert70) shared.append(node('p', '70% budget alert: review remaining work before reserving more.', 'badge blocked'));
    if (!budget.dispatchEnabled) shared.append(node('p', 'New dispatch reservations disabled in this scoped workspace.', 'metadata'));
  } else shared.append(node('p', 'Select a project to inspect the shared workspace budget.', 'empty'));

  const target = element('routines'); target.replaceChildren();
  if (!plan.due.length && !plan.blockers.length) target.append(node('p', 'No due routines or visible blockers at this check.', 'empty'));
  for (const routine of plan.due) target.append(node('div', `${routine.id} · ${routine.timeZone}\nDue ${routine.dueAt} · task ${routine.taskId}`, 'routine-row'));
  for (const task of plan.blockers) target.append(node('div', `Blocked · ${task.title || task.id}`, 'routine-row'));
  if (plan.budget) element('budgets').append(node('p', `${plan.budget.committedCents} cents committed · ${plan.budget.remainingCents} cents available`, 'metadata'));
}
function render() {
  element('open-count').textContent = String(state.tasks.filter(task => task.status !== 'done').length);
  element('blocked-count').textContent = String(state.tasks.filter(task => task.status === 'blocked').length);
  element('reservation-count').textContent = String(state.reservations.length);
  element('record-count').textContent = String(state.records.length);
  renderTasks(); renderDetail();
  const budgets = element('budgets'); budgets.replaceChildren();
  if (!state.budgets.length) budgets.append(node('p', 'No cap configured. Configure a budget through the local CLI before reserving dispatch costs.', 'empty'));
  for (const budget of state.budgets) budgets.append(node('div', `${budget.capCents} cents cap\n${budget.periodStart} → ${budget.periodEnd}`, 'ledger-row'));
  for (const reservation of state.reservations) budgets.append(node('div', `${reservation.id}: ${reservation.actualCents === undefined ? `${reservation.cents} cents reserved` : `${reservation.actualCents} cents actual`}`, 'ledger-row'));
  const history = element('history'); history.replaceChildren();
  if (!state.events.length) history.append(node('li', 'No execution events recorded. Task edits are durable state, not execution events.'));
  for (const event of [...state.events].reverse()) {
    const row = node('li'); row.append(node('span', `${event.kind} · ${event.id} · ${event.outcome || 'started'}`), node('time', event.finishedAt || event.at || '')); history.append(row);
  }
  button('export').disabled = !projectSelect.value;
}
element('task-form').addEventListener('submit', event => { event.preventDefault(); void perform(async () => {
  const title = input('task-title').value.trim();
  if (!title) throw new Error('Enter a task title.');
  const id = identifier('task');
  await command({type: 'task.create', id, projectId: currentProject(), title, visibility: 'private', members: state.projects.find(project => project.id === currentProject())?.members || [], status: 'todo'});
  input('task-title').value = ''; selectedTaskId = id; await refresh(); notice('Task created.');
}); });
element('project-form').addEventListener('submit', event => { event.preventDefault(); void perform(async () => {
  const title = input('project-title').value.trim(); if (!title) throw new Error('Enter a project title.');
  const id = identifier('project'); await command({type: 'project.create', id, title, visibility: 'private', members: []});
  input('project-title').value = ''; await loadProjects(id); notice('Private project created in this local workspace.');
}); });
element('record-form').addEventListener('submit', event => { event.preventDefault(); void perform(async () => {
  const bodyControl = element('record-body');
  if (!(bodyControl instanceof HTMLTextAreaElement)) throw new Error('Record input is unavailable.');
  const body = bodyControl.value.trim();
  const format = select('record-format').value;
  if (format === 'markdown' && !body) throw new Error('Enter a handoff record.');
  const task = state.tasks.find(row => row.id === selectedTaskId); if (!task) throw new Error('Select a task first.');
  /** @type {Record<string,string|number|boolean>} */
  const values = {};
  const key = input('field-key').value.trim();
  if (key) {
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(key) || ['constructor', 'prototype', '__proto__'].includes(key)) throw new Error('Use a field name beginning with a letter, followed by letters, digits, underscores or hyphens.');
    const raw = input('field-value').value;
    const type = select('field-type').value;
    if (type === 'number') {
      if (!raw.trim() || !Number.isFinite(Number(raw))) throw new Error('Enter a finite number for this field.');
      values[key] = Number(raw);
    } else if (type === 'boolean') {
      if (!['true', 'false'].includes(raw.trim())) throw new Error('Enter true or false for a Boolean field.');
      values[key] = raw.trim() === 'true';
    } else values[key] = raw;
  }
  if (format !== 'markdown' && !key) throw new Error('Enter a field name and value for this typed record.');
  if (format === 'markdown' && key) throw new Error('Choose Table or Board to save a typed field, or clear the field name.');
  let thread = state.threads.find(row => row.taskId === task.id);
  if (!thread) {
    thread = {id: identifier('thread'), projectId: task.projectId, taskId: task.id, title: 'Task handoff'};
    await command({type: 'thread.create', ...thread});
    // Refresh after creation so retrying a failed record save reuses the durable thread.
    await refresh();
  }
  await command({type: 'record.create', id: identifier('record'), projectId: task.projectId, taskId: task.id, threadId: thread.id, format, ...(format === 'markdown' ? {body} : {values, relations: []})});
  input('field-key').value = ''; input('field-value').value = '';
  bodyControl.value = ''; await refresh(); notice('Handoff record saved.');
}); });
select('record-format').addEventListener('change', () => {
  const markdown = select('record-format').value === 'markdown';
  const control = element('record-body');
  if (control instanceof HTMLTextAreaElement) { control.required = markdown; control.hidden = !markdown; }
  element('record-body-label').hidden = !markdown;
  element('record-fields').hidden = markdown;
  if (markdown) { input('field-key').value = ''; input('field-value').value = ''; }
});
projectSelect.addEventListener('change', () => { selectedTaskId = ''; void perform(async () => { await refresh(); notice('Project loaded.'); }); });
select('status-filter').addEventListener('change', renderTasks);
button('view-toggle').addEventListener('click', () => { tableView = !tableView; button('view-toggle').textContent = tableView ? 'Board view' : 'Table view'; button('view-toggle').setAttribute('aria-pressed', String(tableView)); renderTasks(); });
button('refresh').addEventListener('click', () => perform(async () => { await loadProjects(); notice('Workspace refreshed.'); }));
button('plan-refresh').addEventListener('click', () => perform(async () => { await refresh(); notice('Dry-run plan refreshed. No work dispatched.'); }));
button('export').addEventListener('click', () => perform(async () => {
  const snapshot = await request(`/api/export?projectId=${encodeURIComponent(currentProject())}`);
  const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2) + '\n'], {type: 'application/json'}));
  const link = node('a'); link.href = url; link.download = 'harness-checkpoint.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000); notice('Checkpoint exported. Keep it within the project’s intended scope.');
}));
input('checkpoint-file').addEventListener('change', async () => {
  const current = ++fileGeneration; checkpoint = null; button('restore').disabled = true;
  const file = input('checkpoint-file').files?.[0];
  if (!file) { element('import-summary').textContent = 'No checkpoint selected.'; return; }
  try {
    if (file.size > 1024 * 1024) throw new Error('Checkpoint exceeds the 1 MiB import limit.');
    const candidate = JSON.parse(await file.text());
    if (current !== fileGeneration) return;
    if (!candidate || candidate.schemaVersion !== 1 || candidate.kind !== 'platform-snapshot' || !candidate.state) throw new Error('Select a version 1 platform checkpoint exported by this harness.');
    checkpoint = candidate;
    element('import-summary').textContent = `${file.name} · ${file.size} bytes. Ready for server validation; restore requires an empty workspace.`;
    button('restore').disabled = busy;
    notice('Checkpoint selected. Review it, then validate and restore.');
  } catch (error) { if (current === fileGeneration) { element('import-summary').textContent = 'Invalid checkpoint. Choose another file.'; notice(errorText(error), true); } }
});
button('restore').addEventListener('click', () => perform(async () => {
  if (checkpoint === null) throw new Error('Select a valid checkpoint first.');
  await request('/api/restore', checkpoint);
  checkpoint = null; input('checkpoint-file').value = ''; element('import-summary').textContent = 'Checkpoint restored.';
  await loadProjects(); notice('Checkpoint validated and restored. No credentials or provider sessions were imported.');
}));
void perform(async () => { await loadProjects(); notice('Local workspace loaded.'); });
