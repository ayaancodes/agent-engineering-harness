import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import * as h from '../lib/harness.mjs';
const t={version:1,id:'sample',goal:'test a local function',author:'builder',acceptance:['returns expected value'],checks:[{id:'unit',script:'verify.mjs',timeoutMs:500}]};
const p={version:1,id:'generic',boundaries:['no external release']};
function fixture(ctx,script='console.log("ok")') {const tmp=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'harness-test-'));ctx.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));const root=path.join(tmp,'task');h.init(root,structuredClone(t),structuredClone(p));fs.writeFileSync(path.join(root,'workspace/verify.mjs'),script);return root;}
const review=(root,extra={})=>({version:1,fingerprint:h.snapshot(root).fingerprint,runId:h.status(root).runId,reviewer:'reviewer',verdict:'pass',scope:['correctness','scope','security'],findings:[],...extra});
const decideCurrent=(root,operator,approval,verdict)=>h.decide(root,operator,approval,verdict,h.status(root).runId,h.status(root).reviewId);
const run=root=>h.check(root,h.snapshot(root).fingerprint,true);
test('happy path, handoff, note, independent review and explicit local decision',async c=>{const r=fixture(c);assert.equal(h.handoff(r).state,'draft');assert.equal(h.handoff(r).goal,t.goal);await h.note(r,'human','Keep acceptance scoped');assert.equal((await run(r)).passed,true);assert.equal(h.status(r).state,'checked');await h.recordReview(r,review(r));assert.equal(h.status(r).state,'reviewed');assert.equal((await decideCurrent(r,'human',h.snapshot(r).fingerprint,'approve')).state,'ready');assert.equal(h.status(r).externalReleasePerformed,false);});
test('execution requires both current fingerprint and explicit execute',async c=>{const r=fixture(c);await assert.rejects(h.check(r,h.snapshot(r).fingerprint,false),/explicit/);await assert.rejects(h.check(r,'0'.repeat(64),true),/explicit/);assert.equal(h.status(r).state,'draft');});
test('check failures block review and decision',async c=>{const r=fixture(c,'process.exit(7)');assert.equal((await run(r)).results[0].code,7);assert.equal(h.status(r).state,'checks_failed');await assert.rejects(h.recordReview(r,review(r)),/passing/);await assert.rejects(decideCurrent(r,'human',h.snapshot(r).fingerprint,'approve'),/passing/);});
test('workspace edit invalidates evidence and rejects old review',async c=>{const r=fixture(c);await run(r);const old=review(r);fs.appendFileSync(path.join(r,'workspace/verify.mjs'),'\n');assert.equal(h.status(r).state,'stale');await assert.rejects(h.recordReview(r,old),/passing/);await run(r);await assert.rejects(h.recordReview(r,old),/stale/);});
test('task and profile changes invalidate snapshot',async c=>{const r=fixture(c);await run(r);const old=h.snapshot(r).fingerprint;const profile=h.readJSON(path.join(r,'profile.json'));profile.boundaries.push('review before release');fs.writeFileSync(path.join(r,'profile.json'),JSON.stringify(profile));assert.notEqual(h.snapshot(r).fingerprint,old);assert.equal(h.status(r).state,'stale');});
test('reviewer differs from author and high findings block pass',async c=>{const r=fixture(c);await run(r);await assert.rejects(h.recordReview(r,review(r,{reviewer:'builder'})),/differ/);await assert.rejects(h.recordReview(r,review(r,{findings:[{severity:'high',text:'unsafe command'}]})),/block/);});
test('review fail, hold, and new run invalidate prior decisions',async c=>{const r=fixture(c);await run(r);await h.recordReview(r,review(r,{verdict:'fail'}));assert.equal(h.status(r).state,'review_failed');await h.recordReview(r,review(r));await decideCurrent(r,'human',h.snapshot(r).fingerprint,'hold');assert.equal(h.status(r).state,'held');await run(r);assert.equal(h.status(r).state,'checked');});
test('timeout and output overflow produce failing evidence',async c=>{const r=fixture(c,'setInterval(()=>{},100)');assert.equal((await run(r)).results[0].timedOut,true);fs.writeFileSync(path.join(r,'workspace/verify.mjs'),'process.stdout.write("x".repeat(100000))');assert.equal((await run(r)).results[0].overflow,true);assert.equal(h.status(r).state,'checks_failed');});
test('checks mutating workspace discard evidence',async c=>{const r=fixture(c,'import fs from "node:fs";fs.writeFileSync("extra.txt","changed")');await assert.rejects(run(r),/changed/);assert.equal(h.status(r).state,'stale');});
test('symlinks, path escape, unknown contract fields and versions rejected',c=>{const r=fixture(c);fs.symlinkSync('/tmp',path.join(r,'workspace/link'));assert.throws(()=>h.snapshot(r),/symlink/);fs.unlinkSync(path.join(r,'workspace/link'));const bad=structuredClone(t);bad.checks[0].script='../escape.mjs';assert.throws(()=>h.init(r+'-bad',bad,p),/relative/);assert.throws(()=>h.init(r+'-bad',{...t,version:2},p),/version/);assert.throws(()=>h.init(r+'-bad',{...t,command:'rm'},p),/fields/);});
test('concurrent writes fail closed with exclusive task lock',async c=>{const r=fixture(c,'setTimeout(()=>{},200)');const first=run(r);await assert.rejects(run(r),/EEXIST/);await first;assert.equal(h.status(r).state,'checked');});
test('CLI rejects options, unsafe command and exits nonzero for failed checks',c=>{const r=fixture(c,'process.exit(2)');const cli=path.resolve('bin/harness.mjs');const call=(...a)=>spawnSync(process.execPath,[cli,...a],{encoding:'utf8'});assert.equal(call('status',r,'--shell','x').status,1);assert.equal(call('check',r,'--approve',h.snapshot(r).fingerprint,'--execute').status,1);assert.equal(JSON.parse(execFileSync(process.execPath,[cli,'status',r],{encoding:'utf8'})).state,'checks_failed');});
test('rerun invalidates ready before the new check completes', async context => {
  const root = fixture(context, 'setTimeout(()=>{},150)');
  await run(root);
  await h.recordReview(root, review(root));
  await decideCurrent(root, 'human', h.snapshot(root).fingerprint, 'approve');
  assert.equal(h.status(root).state, 'ready');
  const pending = run(root);
  assert.equal(h.status(root).state, 'checks_failed');
  await pending;
  assert.equal(h.status(root).state, 'checked');
});
test('replaced review requires another human decision', async context => {
  const root = fixture(context);
  await run(root);
  await h.recordReview(root, review(root));
  await decideCurrent(root, 'human', h.snapshot(root).fingerprint, 'approve');
  await h.recordReview(root, review(root, { reviewer: 'another-reviewer' }));
  assert.equal(h.status(root).state, 'reviewed');
  await assert.rejects(decideCurrent(root, 'human', '0'.repeat(64), 'approve'), /stale/);
});
test('symlink task ancestor and symlink state fail closed', context => {
  const root = fixture(context);
  const link = root + '-link';
  fs.symlinkSync(root, link);
  assert.throws(() => h.status(link), /real directory/);
  const statePath = path.join(root, '.harness/state.json');
  fs.renameSync(statePath, statePath + '.backup');
  fs.symlinkSync(statePath + '.backup', statePath);
  assert.throws(() => h.status(root), /real file/);
});
test('review requires all three substantive scopes', async context => {
  const root = fixture(context);
  await run(root);
  await assert.rejects(h.recordReview(root, review(root, { scope: ['style'] })), /correctness/);
});

test('review cannot replay across same-fingerprint runs', async context => {
  const root = fixture(context);
  await run(root);
  const previousReview = review(root);
  await run(root);
  await assert.rejects(h.recordReview(root, previousReview), /stale review run/);
  assert.equal(h.status(root).state, 'checked');
});
test('delayed human decision cannot approve a replacement review', async context => {
  const root = fixture(context);
  await run(root);
  await h.recordReview(root, review(root));
  const seen = h.status(root);
  await h.recordReview(root, review(root, { reviewer: 'second-reviewer' }));
  await assert.rejects(h.decide(root, 'human', seen.fingerprint, 'approve', seen.runId, seen.reviewId), /stale decision/);
  assert.equal(h.status(root).state, 'reviewed');
});
test('initialization never overwrites an existing task', context => {
  const root = fixture(context);
  const before = fs.readFileSync(path.join(root, 'task.json'), 'utf8');
  assert.throws(() => h.init(root, { ...t, goal: 'overwrite' }, p), /new task/);
  assert.equal(fs.readFileSync(path.join(root, 'task.json'), 'utf8'), before);
});
