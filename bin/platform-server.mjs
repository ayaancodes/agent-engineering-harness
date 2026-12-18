import http from 'node:http';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {openStore} from '../lib/platform-store.mjs';
import {select, exportSnapshot, plan} from '../lib/platform.mjs';

export function createPlatformServer(store) {
  const types = {'platform.html':'text/html','platform.css':'text/css','platform.js':'text/javascript',
    'index.html':'text/html','style.css':'text/css','app.js':'text/javascript','demo.js':'text/javascript','receipt.js':'text/javascript'};
  const assets = new Map(Object.entries(types).map(([name,type])=>['/'+name,{type,bytes:fs.readFileSync(new URL('../ui/'+name,import.meta.url))}]));
  const server = http.createServer(async (request,response)=>{
    response.setHeader('Cache-Control','no-store');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    function json(status,value) {response.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(value));}
    try {
      const host = '127.0.0.1:'+server.address().port;
      const origin = 'http://'+host;
      if(request.headers.host!==host || (request.headers.origin && request.headers.origin!==origin)
        || ['cross-site','same-site'].includes(request.headers['sec-fetch-site'])) {json(403,{error:'Local origin required.'});return;}
      const url = new URL(request.url,origin);
      const asset = assets.get(url.pathname==='/' ? '/index.html':url.pathname);
      if(asset && request.method==='GET' && !url.search) {response.writeHead(200,{'Content-Type':asset.type+'; charset=utf-8'}).end(asset.bytes);return;}
      const state = store.read();
      if(request.method==='GET' && url.pathname==='/api/projects') {
        json(200,state.projects.map(({id,title})=>({id,title})));return;
      }
      if(request.method==='GET' && ['/api/state','/api/plan','/api/export'].includes(url.pathname)) {
        const projectId=url.searchParams.get('projectId');
        // Project selection is an explicit operator action granting this local
        // view its descendant scope. It does not authenticate a second user.
        const scope={projectId,taskIds:state.tasks.filter(task=>task.projectId===projectId).map(task=>task.id)};
        const result=url.pathname==='/api/state'?select(state,scope):url.pathname==='/api/plan'?plan(state,scope,new Date().toISOString()):exportSnapshot(state,scope);
        json(200,result);return;
      }
      if(request.method==='POST' && ['/api/command','/api/restore'].includes(url.pathname)) {
        if(request.headers.origin!==origin || request.headers['content-type']!=='application/json') {json(403,{error:'Same-origin JSON required.'});return;}
        let bytes=0;const chunks=[];
        for await(const chunk of request) {
          bytes+=chunk.length;
          if(bytes>1024*1024) {json(413,{error:'Input exceeds 1 MiB.'});return;}
          chunks.push(chunk);
        }
        const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(url.pathname==='/api/restore') store.restore(input); else store.command(input);
        json(200,{saved:true});return;
      }
      json(404,{error:'Unknown route.'});
    } catch(error) {json(400,{error:error.message});}
  });
  server.requestTimeout=10000;
  return server;
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const [directory,portText='4320',...extra]=process.argv.slice(2);
  const port=Number(portText);
  if(!directory||extra.length||!Number.isInteger(port)||port<0||port>65535) throw new Error('Usage: node bin/platform-server.mjs STORE [port]');
  const store=openStore(directory);
  const server=createPlatformServer(store);
  server.once('error',error=>{store.close();console.error(error.message);process.exitCode=1;});
  server.listen(port,'127.0.0.1',()=>console.log('Workspace: http://127.0.0.1:'+server.address().port+'/platform.html'));
  process.once('SIGINT',()=>server.close(()=>{store.close();process.exit();}));
  process.once('SIGTERM',()=>server.close(()=>{store.close();process.exit();}));
}
