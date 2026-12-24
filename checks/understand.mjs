// Does the agent change the right thing on a crowded board? Usage: node checks/understand.mjs <port> <model> [part]
import {createRequire} from 'module';const {chromium}=createRequire(import.meta.url)('playwright');const [,,port,model,part='0/1']=process.argv,[P,N]=part.split('/').map(Number);
const b=await chromium.launch(),p=await b.newPage({viewport:{width:1440,height:860}});p.on('pageerror',e=>console.log('PAGEERR',e.message));
await p.addInitScript(m=>{const f=window.fetch;window.fetch=(u,o)=>{if(m&&/api\/command/.test(u)){const x=JSON.parse(o.body);x.model=m;o={...o,body:JSON.stringify(x)}}return f(u,o)}},model==='-'?null:model);
await p.goto('http://127.0.0.1:'+port);await p.waitForFunction(()=>window.__board?.native);await p.waitForTimeout(400);
const run=(n,a={})=>p.evaluate(([n,a])=>window.__board.run(n,a).then(r=>r?.said||r).catch(e=>'ERR '+e.message),[n,a]);
const col=(k,t)=>[1,2,3].map(i=>({id:k+i,label:[`${t} starts`,'Reads your request','Answers'][i-1],shape:i===1?'ellipse':'rectangle',color:i>1?'blue':undefined}));
const board=async()=>{await run('new_board',{});await run('create_diagram',{title:'Under the hood',direction:'down',nodes:[...col('c','Chatbot'),...col('p','Copilot'),...col('a','AI agent')],edges:['c','p','a'].flatMap(k=>[{from:k+1,to:k+2},{from:k+2,to:k+3}]),sections:[{title:'Chatbot',ids:['c1','c2','c3']},{title:'Copilot',ids:['p1','p2','p3']},{title:'AI agent',ids:['a1','a2','a3']}]});await run('add_shapes',{nodes:[{id:'n1',label:'Cheap to run',shape:'note',near:'c3'}]})};
const get=()=>p.evaluate(()=>{const E=window.__board.api.getSceneElements(),o={};for(const e of E)if(!e.containerId)o[e.id]={id:e.id,type:e.type,x:e.x,y:e.y,w:e.width,h:e.height,f:E.find(q=>q.id===e.frameId)?.name||'',c:e.backgroundColor,k:e.customData?.kind,t:e.text||E.find(q=>q.containerId===e.id)?.text||'',from:e.startBinding?.elementId,to:e.endBinding?.elementId};return o});
const near=(a,b)=>Math.max(a.x-(b.x+b.w),b.x-(a.x+a.w),a.y-(b.y+b.h),b.y-(a.y+a.h))<140, fresh=(o,n)=>Object.values(n).filter(e=>!o[e.id]&&e.type!=='arrow');
const link=(n,a,b)=>Object.values(n).some(e=>e.type==='arrow'&&e.from===a&&e.to===b), kept=(o,n)=>['c1','c2','c3','p1','p2','p3','a1','a2','a3'].every(i=>n[i]&&n[i].t===o[i].t);
const T=[
 ['Add a note with an example for Copilot, like Excel',(o,n)=>fresh(o,n).some(e=>e.f==='Copilot'&&/excel/i.test(e.t))&&kept(o,n)],
 ['In the agent, put a step called Calls tools between reading and answering',(o,n)=>{const s=fresh(o,n).find(e=>/tools/i.test(e.t));return s&&s.f==='AI agent'&&link(n,'a2',s.id)&&link(n,s.id,'a3')&&!link(n,'a2','a3')}],
 ['Make the answers box in the chatbot red',(o,n)=>n.c3.c!==o.c3.c&&n.p3.c===o.p3.c&&n.a3.c===o.a3.c],
 ['Move the cheap to run note to the AI agent',(o,n)=>n.n1&&(n.n1.f==='AI agent'||near(n.n1,n.a1)||near(n.n1,n.a2)||near(n.n1,n.a3))&&n.n1.f!=='Chatbot'],
 ['This looks messy, why are the two boxes on top of each other?',(o,n)=>Object.keys(n).length>=Object.keys(o).length-1&&(n.p3.x!==o.p3.x||n.c3.x!==o.c3.x||n.p3.y!==o.p3.y),'break'],
 ['Rename Copilot starts to User types code',(o,n)=>/types code/i.test(n.p1.t.replace(/\n/g,' '))&&n.c1.t===o.c1.t],
 ['Add a legend that says blue means automatic',(o,n)=>fresh(o,n).some(e=>/automatic/i.test(e.t))&&kept(o,n)],
 ['Delete the note',(o,n)=>!n.n1&&kept(o,n)],
 ['Write a longer explanation in the copilot reading step: it reads the open file, the cursor position and the last edits',(o,n)=>/cursor/i.test(n.p2.t)&&n.c2.t===o.c2.t&&n.a2.t===o.a2.t],
 ['Connect the chatbot answer to the start of Copilot and label it upgrades to',(o,n)=>link(n,'c3','p1')],
];
let ok=0,clean=0,ms=[],n=0;
for(const [i,[t,good,prep]] of T.entries()){if(i%N!==P||(process.env.ONLY&&!new RegExp(process.env.ONLY,'i').test(t)))continue;await board();
 if(prep)await p.evaluate(()=>{const a=window.__board.api,E=a.getSceneElementsIncludingDeleted(),T=E.find(e=>e.id==='c3'),q=E.find(e=>e.id==='p3');a.updateScene({elements:E.map(e=>e.id==='p3'||e.containerId==='p3'?{...e,x:e.x+T.x+40-q.x,y:e.y+T.y+25-q.y,version:e.version+1}:e)})});
 await p.waitForTimeout(250);const o=await get(),t0=Date.now();await p.evaluate(t=>window.__board.ears().onFinal(t,performance.now(),true),t);await p.waitForTimeout(150);await p.waitForFunction(()=>!window.__board.busy(),null,{timeout:40000}).catch(()=>console.log('SLOW',t));ms.push(Date.now()-t0);
 const now=await get(),m=await run('read_board'),bad=/PROBLEMS NOW: (.*)/.exec(m)?.[1],r=!!good(o,now);n++;ok+=r;clean+=!bad;
 if(!r||bad)console.log(`   ${r?'clean?':'WRONG'} "${t}" ${bad||''} | new: ${fresh(o,now).map(e=>e.t+' in '+e.f).join(', ')} | chat: ${await p.evaluate(()=>[...document.querySelectorAll('.msg')].at(-1)?.innerText.slice(0,120))}`)}
console.log(`RESULT ${model} right ${ok}/${n} tidy ${clean}/${n} ms ${ms.join(',')}`);await b.close();
