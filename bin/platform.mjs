import fs from 'node:fs';
import {openStore} from '../lib/platform-store.mjs';
import {select, exportSnapshot, plan, selectForAgent, exportForAgent, resolveRoute} from '../lib/platform.mjs';

const [command,directory,...args] = process.argv.slice(2);
let store;
try {
  if(!directory || !['command','read','export','restore','plan','handoff','worker-read','worker-export','route'].includes(command)) {
    throw new Error('Usage: node bin/platform.mjs command|read|export|restore|plan|handoff STORE [projectId taskId,...]. command/restore read JSON from stdin.');
  }
  store = openStore(directory);
  let result;
  if(['command','restore'].includes(command)) {
    if(args.length) throw new Error('Unexpected arguments.');
    const input = fs.readFileSync(0,'utf8');
    if(Buffer.byteLength(input)>1024*1024) throw new Error('Input exceeds 1 MiB.');
    const data = JSON.parse(input);
    if(command==='command') store.command(data); else store.restore(data);
    result = {saved:true};
  } else if(command==='route') {
    if(args.length!==1) throw new Error('route requires projectId.');
    result=resolveRoute(store.read(),args[0]);
  } else if(command==='worker-read' || command==='worker-export') {
    if(args.length!==3) throw new Error('Worker command requires trusted agentId, projectId, taskIds.');
    const scope={projectId:args[1],taskIds:args[2] ? args[2].split(','):[]};
    result=command==='worker-read' ? selectForAgent(store.read(),scope,args[0]) : exportForAgent(store.read(),scope,args[0]);
  } else {
    if(args.length<2 || args.length>3) throw new Error('Explicit projectId and comma-separated taskIds required (use empty string for no tasks).');
    const scope = {projectId:args[0],taskIds:args[1] ? args[1].split(','):[], attachmentIds:args[2] ? args[2].split(','):[]};
    const state = store.read();
    result = command==='read' || command==='handoff' ? select(state,scope) : command==='export' ? exportSnapshot(state,scope) : plan(state,scope,new Date().toISOString());
  }
  if(command==='handoff') {
    const literal = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const lines=['# Local handoff snapshot','','Operator-selected local records. Review before transferring.',''];
    for(const task of result.tasks) {
      lines.push('## '+literal(task.title),'', 'Task '+literal(task.id)+' · '+task.status,'');
      for(const thread of result.threads.filter(row=>row.taskId===task.id)) {
        lines.push('### '+literal(thread.title),'');
        for(const record of result.records.filter(row=>row.threadId===thread.id)) {
          if(record.relations?.length) lines.push('Related records: '+record.relations.map(literal).join(', '),'');
          lines.push(record.format+' · '+literal(record.id),'',...(record.body || JSON.stringify(record.values)).split('\n').map(line=>'    '+line),'');
        }
      }
    }
    console.log(lines.join('\n'));
  } else console.log(JSON.stringify(result,null,2));
} catch(error) {console.error(error.message);process.exitCode=1;}
finally {store?.close();}
