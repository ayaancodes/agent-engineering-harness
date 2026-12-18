import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {createState, apply, restoreSnapshot} from './platform.mjs';

// A store has one process-wide writer lock, held by the server or CLI.
// The parent must already exist and every path component must be real.
export function openStore(directory) {
  const absolute = path.resolve(directory);
  let component = path.parse(absolute).root;
  for (const segment of absolute.slice(component.length).split(path.sep)) {
    component = path.join(component, segment);
    if (fs.existsSync(component) && fs.lstatSync(component).isSymbolicLink()) throw new Error('Store symlinks are prohibited.');
  }
  fs.mkdirSync(absolute, {mode:0o700, recursive:true});
  const lock = path.join(absolute,'.writer');
  try { fs.mkdirSync(lock, {mode:0o700}); }
  catch(error) {
    if(error.code==='EEXIST') throw new Error('EEXIST: writer lock exists at '+lock+'. Stop its server or CLI first. For crash recovery, verify all writers stopped and follow docs/LOCAL-PLATFORM.md#interrupted-writer-recovery.');
    throw error;
  }
  const file = path.join(absolute,'platform.json');
  try {
    if (fs.existsSync(file) && (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink())) throw new Error('Invalid store file.');
    if (fs.existsSync(file) && fs.statSync(file).size > 1024*1024) throw new Error('Store exceeds 1 MiB.');
    let state = fs.existsSync(file) ? restoreSnapshot({schemaVersion:1,kind:'platform-snapshot',state:JSON.parse(fs.readFileSync(file,'utf8'))}) : createState();
    function save(candidate) {
      const bytes = JSON.stringify(candidate,null,2);
      if (Buffer.byteLength(bytes) > 1024*1024) throw new Error('Store exceeds 1 MiB.');
      const temporary = path.join(absolute,crypto.randomUUID()+'.tmp');
      try {fs.writeFileSync(temporary,bytes,{mode:0o600,flag:'wx'});fs.renameSync(temporary,file);}
      finally {if(fs.existsSync(temporary)) fs.unlinkSync(temporary);}
      state = candidate;
      return structuredClone(state);
    }
    return {
      read:()=>structuredClone(state),
      command:command=>save(apply(state,command)),
      restore:snapshot=>{
        if(state.projects.length) throw new Error('Restore requires an empty store.');
        return save(restoreSnapshot(snapshot));
      },
      close:()=>fs.rmdirSync(lock),
    };
  } catch(error) {fs.rmdirSync(lock);throw error;}
}
