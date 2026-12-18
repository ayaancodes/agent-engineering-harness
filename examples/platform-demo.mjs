import {createState, apply, exportSnapshot} from '../lib/platform.mjs';
let state=createState();
const commands=[
 {type:'project.create',id:'sample',title:'Sample studio',visibility:'private'},
 {type:'task.create',id:'handoff',projectId:'sample',title:'Prepare a portable handoff',status:'active',visibility:'private'},
 {type:'thread.create',id:'discussion',projectId:'sample',taskId:'handoff',title:'Implementation notes'},
 {type:'record.create',id:'note',projectId:'sample',taskId:'handoff',threadId:'discussion',format:'markdown',body:'Verify the selected scope, then restore the checkpoint in a fresh directory.'},
 {type:'budget.configure',projectId:'sample',capCents:2500,periodStart:'2026-01-01T00:00:00.000Z',periodEnd:'2027-01-01T00:00:00.000Z'},
 {type:'budget.reserve',id:'reservation',projectId:'sample',taskId:'handoff',cents:100,at:'2026-12-01T12:00:00.000Z'},
 {type:'routine.create',id:'checkpoint',projectId:'sample',taskId:'handoff',timeZone:'UTC',dueAt:'2026-12-01T12:00:00.000Z'}
];
for(const command of commands) state=apply(state,command);
console.log(JSON.stringify(exportSnapshot(state,{projectId:'sample',taskIds:['handoff']}),null,2));
