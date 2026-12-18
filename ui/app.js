import { demo } from './demo.js';
import { parseReceipt, receiptEvents } from './receipt.js';

const elements = Object.fromEntries(
  [...document.querySelectorAll('[id]')]
    .filter(element => element instanceof HTMLElement)
    .map(element => [element.id, element])
);
function requireRoleFilter() {
  const control = document.getElementById('role-filter');
  if (!(control instanceof HTMLSelectElement)) throw new Error('Role filter is missing.');
  return control;
}
function requireReceiptInput() {
  const control = document.getElementById('receipt-file');
  if (!(control instanceof HTMLInputElement)) throw new Error('Receipt input is missing.');
  return control;
}
const roleFilter = requireRoleFilter();
const receiptFile = requireReceiptInput();
const roleLabels = {operator: 'Operator', builder: 'Builder', check: 'Check runner', review: 'Reviewer', decision: 'Decision'};
let mode = 'demo';
let importedReceipt = null;
let replayStep = 0;
let selectedId = demo.events[0].id;
let replayTimer = null;
let importGeneration = 0;
let importError = '';

/**
 * @template {keyof HTMLElementTagNameMap} T
 * @param {T} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[T]}
 */
function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
function stopReplay() {
  clearInterval(replayTimer);
  replayTimer = null;
}
function allEvents() {
  return mode === 'demo' ? demo.events.slice(0, replayStep + 1) : importedReceipt ? receiptEvents(importedReceipt) : [];
}
function filteredEvents() {
  const role = roleFilter.value;
  return allEvents().filter(event => role === 'all' || event.role === role);
}
function outcomeBadge(outcome) {
  const positive = ['pass', 'passed', 'approved', 'approve'].includes(outcome);
  const negative = ['fail', 'failed', 'hold'].includes(outcome);
  return createElement('span', 'badge' + (positive ? ' positive' : negative ? ' negative' : ''), outcome);
}
function applicabilityBadge(event) {
  return createElement('span', 'badge' + (event.applicable ? '' : ' negative'), mode === 'demo' ? 'synthetic' : event.applicable ? 'current at export' : 'not applicable');
}
function renderDetails(event) {
  const container = elements['detail-content'];
  container.replaceChildren();
  if (!event) {
    const empty = createElement('div', 'empty-state');
    empty.append(createElement('strong', '', 'No record selected'), createElement('span', '', 'Import a local CLI receipt or select a record from the activity tape.'));
    container.append(empty);
    return;
  }
  container.append(createElement('p', 'detail-role', roleLabels[event.role]), createElement('h3', 'detail-label', event.label));
  const badges = createElement('div', 'detail-badges');
  badges.append(outcomeBadge(event.outcome), applicabilityBadge(event));
  container.append(badges);
  const details = createElement('dl', 'details');
  for (const [label, value] of [['Recorded', event.at], ...event.details]) {
    const row = createElement('div');
    row.append(createElement('dt', '', label), createElement('dd', '', value));
    details.append(row);
  }
  container.append(details);
}
function render() {
  const restoreTapeFocus = document.activeElement instanceof HTMLElement
    && document.activeElement.classList.contains('event-row');
  const visibleEvents = filteredEvents();
  let selected = visibleEvents.find(event => event.id === selectedId);
  if (!selected) {
    selected = visibleEvents.at(-1);
    selectedId = selected?.id ?? null;
  }
  const isDemo = mode === 'demo';
  elements['demo-mode'].classList.toggle('active', isDemo);
  elements['import-mode'].classList.toggle('active', !isDemo);
  elements['demo-mode'].setAttribute('aria-pressed', String(isDemo));
  elements['import-mode'].setAttribute('aria-pressed', String(!isDemo));
  elements['source-value'].textContent = isDemo ? 'Synthetic demo' : importedReceipt ? 'Local receipt' : 'No receipt';
  elements['state-value'].textContent = isDemo ? ['scoped', 'scoped', 'prepared', 'checked', 'reviewed', 'ready'][replayStep] : importedReceipt?.state ?? '—';
  elements['record-count'].textContent = String(visibleEvents.length).padStart(2, '0') + ' / ' + String(isDemo ? demo.events.length : allEvents().length).padStart(2, '0');
  elements['fingerprint-value'].textContent = isDemo ? demo.fingerprint : importedReceipt?.fingerprint ?? 'Import a version 1 receipt';
  elements['notice'].textContent = importError || (isDemo ? 'SYNTHETIC DEMO · Replay illustrates tool calls and handoffs. Nothing is executed.' : importedReceipt ? 'LOCAL SNAPSHOT · Reported evidence at export. This viewer cannot verify files, identity, or execution.' : 'Select a version 1 receipt JSON exported by the harness CLI. Files are read locally, never uploaded.');
  elements['notice'].classList.toggle('error', Boolean(importError));
  elements['clear-import'].hidden = !importedReceipt && !importError;
  elements['replay-controls'].hidden = !isDemo;
  elements['previous'].toggleAttribute('disabled', replayStep === 0);
  elements['next'].toggleAttribute('disabled', replayStep === demo.events.length - 1);
  elements['play'].textContent = replayTimer ? 'Pause replay' : replayStep === demo.events.length - 1 ? 'Replay again' : 'Play replay';
  elements['replay-position'].textContent = `${String(replayStep + 1).padStart(2, '0')} / ${String(demo.events.length).padStart(2, '0')}`;
  elements['topology-kind'].textContent = isDemo ? 'SYNTHETIC' : 'REPORTED RECORDS';
  elements['graph-context'].textContent = isDemo ? 'Illustrative routing only' : 'Role mapping only; no inferred calls';
  elements['trust-copy'].textContent = isDemo ? 'Synthetic examples explain the protocol. They are not evidence of a real run.' : 'Imported evidence is operator-attested. Current means applicable to the fingerprint reported at export, not verified against a live workspace. A ready state does not mean a release occurred.';
  elements['footer-mode'].textContent = isDemo ? 'Demo data · illustrative tool calls' : 'Receipt snapshot · no inferred tool calls';
  for (const node of document.querySelectorAll('[data-node]')) node.classList.toggle('selected', node.getAttribute('data-node') === selected?.role);
  for (const route of document.querySelectorAll('[data-route]')) route.classList.toggle('selected', route.getAttribute('data-route') === selected?.role);
  const list = elements['event-list'];
  list.replaceChildren();
  for (const event of visibleEvents) {
    const row = createElement('button', 'event-row');
    row.type = 'button';
    row.setAttribute('aria-pressed', String(event.id === selectedId));
    row.setAttribute('aria-label', `${roleLabels[event.role]}: ${event.label}, ${event.outcome}`);
    row.append(createElement('span', 'event-time', event.at), createElement('span', 'event-role', roleLabels[event.role]), createElement('span', 'event-label', event.label));
    const outcomes = createElement('span', 'event-outcomes');
    outcomes.append(outcomeBadge(event.outcome), applicabilityBadge(event));
    row.append(outcomes);
    row.addEventListener('click', () => { selectedId = event.id; render(); });
    list.append(row);
  }
  if (!visibleEvents.length) list.append(createElement('div', 'empty-state', allEvents().length ? 'No records match this role. Choose All roles to see the available evidence.' : importedReceipt ? 'This receipt has no run, review, or decision records yet.' : 'No imported evidence. Choose Import JSON to inspect a local receipt.'));
  renderDetails(selected);
  if (restoreTapeFocus) {
    const selectedButton = list.querySelector('button[aria-pressed="true"]');
    if (selectedButton instanceof HTMLButtonElement) selectedButton.focus({preventScroll: true});
    else roleFilter.focus({preventScroll: true});
  }
}
function advanceReplay(amount) {
  replayStep = Math.max(0, Math.min(demo.events.length - 1, replayStep + amount));
  selectedId = demo.events[replayStep].id;
  if (replayStep === demo.events.length - 1) stopReplay();
  render();
}
elements['demo-mode'].addEventListener('click', () => {
  importGeneration++;
  stopReplay();
  mode = 'demo';
  importError = '';
  selectedId = demo.events[replayStep].id;
  render();
});
elements['import-mode'].addEventListener('click', () => {
  importGeneration++;
  stopReplay();
  mode = 'import';
  render();
});
elements['previous'].addEventListener('click', () => { stopReplay(); advanceReplay(-1); });
elements['next'].addEventListener('click', () => { stopReplay(); advanceReplay(1); });
elements['play'].addEventListener('click', () => {
  if (replayTimer) stopReplay();
  else {
    if (replayStep === demo.events.length - 1) { replayStep = 0; selectedId = demo.events[0].id; }
    replayTimer = setInterval(() => advanceReplay(1), 1800);
  }
  render();
});
elements['role-filter'].addEventListener('change', render);
elements['clear-import'].addEventListener('click', () => {
  importGeneration++;
  importedReceipt = null;
  importError = '';
  receiptFile.value = '';
  mode = 'import';
  stopReplay();
  render();
});
elements['receipt-file'].addEventListener('change', async event => {
  const file = receiptFile.files?.[0];
  if (!file) return;
  const generation = ++importGeneration;
  stopReplay();
  mode = 'import';
  importedReceipt = null;
  importError = '';
  selectedId = null;
  render();
  try {
    if (file.size > 128 * 1024) throw new Error('Receipt exceeds 128 KiB.');
    const content = await file.text();
    if (generation !== importGeneration) return;
    importedReceipt = parseReceipt(content);
    roleFilter.value = 'all';
  } catch (error) {
    if (generation !== importGeneration) return;
    importError = `Import rejected: ${error instanceof Error ? error.message : 'Unable to read this file.'}`;
  }
  if (generation !== importGeneration) return;
  receiptFile.value = '';
  render();
});
const narrowViewport = window.matchMedia('(max-width: 720px)');
function resizeDiagram() {
  document.querySelector('.routing-stage svg').setAttribute('viewBox', narrowViewport.matches ? '100 20 480 390' : '0 0 680 460');
}
narrowViewport.addEventListener('change', resizeDiagram);
resizeDiagram();
window.addEventListener('pagehide', stopReplay);
render();
