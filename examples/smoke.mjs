import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const scratch=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'agent-harness-demo-'));const root=path.join(scratch,'task');
const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[path.join(project,'bin/harness.mjs'),...args],{encoding:'utf8',env:{}}));
try {
 cli('init',root,'--task',path.join(project,'examples/task.json'),'--profile',path.join(project,'examples/operator-led.profile.json'));
 fs.cpSync(path.join(project,'examples/fixture'),path.join(root,'workspace'),{recursive:true});
 const brief=cli('handoff',root);assert.equal(brief.state,'draft');
 const run=cli('check',root,'--approve',brief.fingerprint,'--execute');assert.equal(run.passed,true);
 const rp=path.join(scratch,'review.json');fs.writeFileSync(rp,JSON.stringify({version:1,fingerprint:brief.fingerprint,runId:run.id,reviewer:'demo-reviewer',verdict:'pass',scope:['correctness','scope','security'],findings:[]}));
 const importedReview=cli('review',root,'--file',rp);
 assert.equal(cli('decide',root,'--operator','demo-human','--approve',brief.fingerprint,'--verdict','approve','--run',run.id,'--review',importedReview.id).state,'ready');
 fs.appendFileSync(path.join(root,'workspace/greet.mjs'),'\n');assert.equal(cli('status',root).state,'stale');
 console.log(JSON.stringify({smoke:'passed',workflow:'CLI init -> brief -> check -> simulated reviewer attestation -> local decision -> stale on edit',externalReleasePerformed:false}));
} finally {fs.rmSync(scratch,{recursive:true,force:true});}
