import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {parseReceipt, receiptEvents, MAX_RECEIPT_BYTES} from '../ui/receipt.js';
import {createPreview} from '../bin/preview.mjs';

const draft = {version: 1, kind: 'task_receipt', state: 'draft', fingerprint: 'a'.repeat(64),
  latestRun: null, latestReview: null, latestDecision: null, externalReleasePerformed: false};

test('viewer rejects broad, malformed, oversized and internally inconsistent imports', () => {
  for (const input of [JSON.stringify({...draft, notes: []}), JSON.stringify({...draft, state: 'ready'}),
    JSON.stringify({...draft, externalReleasePerformed: true}), JSON.stringify({...draft, version: 2}),
    '{"kind":"handoff"}', '', 'x'.repeat(MAX_RECEIPT_BYTES + 1)]) {
    assert.throws(() => parseReceipt(input));
  }
  assert.deepEqual(receiptEvents(parseReceipt(JSON.stringify(draft))), []);
});

test('CLI receipts render the latest evidence across review, replacement and source changes', t => {
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'terminal-test-'));
  t.after(() => fs.rmSync(scratch, {recursive:true, force:true}));
  const root = path.join(scratch, 'capsule');
  const cli = (...args) => execFileSync(process.execPath, ['bin/harness.mjs', ...args], {encoding:'utf8'});
  const read = () => parseReceipt(cli('receipt', root));
  cli('init', root, '--task','examples/task.json','--profile','examples/operator-led.profile.json');
  fs.cpSync('examples/fixture', path.join(root, 'workspace'), {recursive:true});
  const fingerprint = read().fingerprint;
  const check = () => JSON.parse(cli('check',root,'--approve',fingerprint,'--execute'));
  const run = check();
  assert.equal(read().state, 'checked');
  const reviewFile = path.join(scratch,'review.json');
  fs.writeFileSync(reviewFile, JSON.stringify({version:1, fingerprint, runId:run.id, reviewer:'fixture-reviewer',
    verdict:'pass', scope:['correctness','scope','security'], findings:[]}));
  const review = JSON.parse(cli('review', root, '--file',reviewFile));
  cli('decide',root,'--operator','fixture-operator','--approve',fingerprint,'--verdict','approve',
    '--run',run.id,'--review',review.id);
  const ready = read();
  assert.deepEqual(receiptEvents(ready).map(event => event.role), ['check','review','decision']);
  assert.equal(ready.state,'ready');
  assert.ok(receiptEvents(ready).every(event => event.applicable));
  const overbroad = structuredClone(ready);
  overbroad.latestRun.checks[0].output = 'raw log';
  assert.throws(() => parseReceipt(JSON.stringify(overbroad)), /unexpected fields/);
  check();
  const rerun = read();
  assert.equal(rerun.state,'checked');
  assert.equal(receiptEvents(rerun).find(event => event.role === 'review').applicable,false);
  fs.appendFileSync(path.join(root,'workspace/greet.mjs'),'\n');
  const stale = read();
  assert.equal(stale.state,'stale');
  assert.ok(receiptEvents(stale).every(event => !event.applicable));
});

test('preview serves only bundled viewer assets, accepts GET and HEAD on its numeric loopback origin', async t => {
  const server = createPreview();
  server.listen(0,'127.0.0.1');
  await once(server, 'listening');
  t.after(() => {server.closeAllConnections(); return new Promise(resolve => server.close(resolve));});
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const pathname of ['/','/style.css','/app.js','/demo.js','/receipt.js']) {
    const response = await fetch(origin + pathname);
    assert.equal(response.status,200,pathname);
    assert.match(response.headers.get('Content-Security-Policy'), /connect-src 'none'/);
    assert.ok((await response.text()).length > 0);
  }
  for (const pathname of ['/README.md','/.git/config','/ui/','/test','/etc/passwd','/receipt.json','/?file=workspace']) {
    assert.equal((await fetch(origin + pathname)).status,404,pathname);
  }
  assert.equal((await fetch(origin + '/', {method:'POST'})).status,405);
  assert.equal(await (await fetch(origin + '/', {method:'HEAD'})).text(),'');
  // node:http preserves the supplied Host header across supported Node versions.
  const {get} = await import('node:http');
  await new Promise((resolve,reject) => {
    get(origin, {headers:{Host:'different.local'}}, response => {
      response.resume();
      try {assert.equal(response.statusCode,403); resolve();} catch (error) {reject(error);}
    }).on('error',reject);
  });
});

test('failed or incomplete runs remain applicable evidence and expose bounded diagnostics', () => {
  const id = '3241860e-644d-41db-9c0d-42347da3ecfa';
  const run = {id, fingerprint:draft.fingerprint, at:'2026-12-18T12:00:00.000Z',
    passed:false, applicable:true, checks:[]};
  const receipt = {...draft, state:'checks_failed', latestRun:run};
  assert.match(JSON.stringify(receiptEvents(parseReceipt(JSON.stringify(receipt)))), /No completed checks/);
  run.checks.push({id:'unit', code:null, signal:'SIGKILL', executionError:false, timedOut:true,
    overflow:false, passed:false, applicable:true});
  const [event] = receiptEvents(parseReceipt(JSON.stringify(receipt)));
  assert.equal(event.outcome,'fail');
  assert.equal(event.applicable,true);
  assert.match(JSON.stringify(event.details), /timeout/);
  run.checks.push({...run.checks[0]});
  assert.throws(() => parseReceipt(JSON.stringify(receipt)), /Duplicate/);
});
