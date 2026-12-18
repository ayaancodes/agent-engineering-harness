import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openStore} from '../lib/platform-store.mjs';
import {exportSnapshot,select} from '../lib/platform.mjs';
function fixture(t) {
 const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'platform-store-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return root;
}
test('durable selected checkpoint restores in a fresh store and rejects concurrent writers',t=>{
 const root=fixture(t);const store=openStore(path.join(root,'source'));
 assert.throws(()=>openStore(path.join(root,'source')),/EEXIST/);
 store.command({type:'project.create',id:'sample',title:'Sample',members:[],visibility:'private'});
 store.command({type:'task.create',id:'one',projectId:'sample',title:'One',members:[],visibility:'private',status:'todo'});
 const scope={projectId:'sample',taskIds:['one']};
 const snapshot=exportSnapshot(store.read(),scope);
 const before=fs.readFileSync(path.join(root,'source','platform.json'),'utf8');
 assert.throws(()=>store.command({type:'task.status',id:'one',projectId:'wrong',status:'done'}));
 assert.equal(fs.readFileSync(path.join(root,'source','platform.json'),'utf8'),before);
 store.close();
 const reopened=openStore(path.join(root,'source'));
 assert.deepEqual(exportSnapshot(reopened.read(),scope),snapshot);
 reopened.close();
 const restored=openStore(path.join(root,'restored'));
 restored.restore(JSON.parse(JSON.stringify(snapshot)));
 assert.deepEqual(select(restored.read(),scope),snapshot.state);
 assert.throws(()=>restored.restore(snapshot),/empty/);
 restored.close();
});
test('store rejects symlink file and ancestor',t=>{
 const root=fixture(t);fs.mkdirSync(path.join(root,'actual'));
 fs.symlinkSync(path.join(root,'actual'),path.join(root,'alias'));
 assert.throws(()=>openStore(path.join(root,'alias')),/symlink/);
 fs.writeFileSync(path.join(root,'target'),'{}');
 fs.symlinkSync(path.join(root,'target'),path.join(root,'actual','platform.json'));
 assert.throws(()=>openStore(path.join(root,'actual')),/Invalid store/);
});
