// Talking while it draws. Usage: node checks/talk.mjs <port> <case>
import {createRequire} from 'module';const {chromium}=createRequire(import.meta.url)('playwright');const [,,port,which]=process.argv;
const b=await chromium.launch(),p=await b.newPage({viewport:{width:1440,height:860}});p.on('pageerror',e=>console.log('PAGEERR',e.message));p.on('console',m=>m.type()==='error'&&!/unload/.test(m.text())&&console.log('CON',m.text().slice(0,200)));
await p.goto('http://127.0.0.1:'+port);await p.waitForFunction(()=>window.__board?.native);await p.waitForTimeout(400);
const hear=(n,...a)=>p.evaluate(([n,a])=>{window.__board.ears()[n](...a)},[n,a]),now=()=>p.evaluate(()=>performance.now()),wait=ms=>p.waitForTimeout(ms);
const words=()=>p.evaluate(()=>window.__board.api.getSceneElements().filter(e=>e.text&&!e.customData?.draft).map(e=>e.text.replace(/\n/g,' '))),shapes=()=>p.evaluate(()=>window.__board.api.getSceneElements().filter(e=>e.type!=='text'&&e.type!=='arrow').length);
const idle=()=>p.waitForFunction(()=>!window.__board.busy(),null,{timeout:45000});const chat=()=>p.evaluate(()=>[...document.querySelectorAll('.msg')].map(e=>e.innerText.trim().replace(/\s+/g,' ').slice(0,80)));
const say=async(t,{lull}={})=>{await hear('onStart');await wait(80);await hear('onInterim',t.replace(/[.?!]$/,''));if(lull)await hear('onLull',t.replace(/[.?!]$/,''),await now());await wait(lull?600:300);await hear('onFinal',t,await now()-(lull?600:400),true)};
const begun=()=>p.waitForFunction(()=>window.__board.api.getSceneElements().length>1,null,{timeout:30000});
const show=async l=>console.log(`[${which}] ${l}\n   words: ${(await words()).join(' | ').slice(0,420)}\n   chat: ${(await chat()).join(' / ')}`);
const cases={
 async early(){let t=await now();await say('Draw a login flow with four steps.',{lull:true});await begun();console.log('first shape after',Math.round(await now()-t),'ms');await idle();await show('early start');},
 async changed(){await hear('onStart');await hear('onInterim','Draw a login flow');await hear('onLull','Draw a login flow',await now());await wait(900);const n=await shapes();await hear('onInterim','Draw a login flow for a hospital');await wait(300);await hear('onFinal','Draw a login flow for a hospital.',await now(),true);console.log('shapes before you finished:',n);await wait(200);await idle();await show('changed mind');},
 async pause(){await say('Draw a detailed eight step order pipeline from cart to delivery.');await begun();await hear('onStart');await wait(150);const a=await p.evaluate(()=>window.__board.api.getSceneElements().length);await wait(1500);const c=await p.evaluate(()=>window.__board.api.getSceneElements().length);console.log('while you speak:',a,'->',c);await hear('onFinal','Okay, nice.',await now(),true);await idle();await show('pause and carry on');},
 async correct(){await say('Draw a detailed eight step order pipeline from cart to delivery.');await begun();await say('No, make it only three steps: cart, pay, ship.');await idle();await show('correct');},
 async correct2(){await say('Draw how a user logs in with Google.');await begun();await say('Actually, use GitHub instead.');await idle();await show('correct2');},
 async drop(){await say('Draw a three step signup flow.');await begun();await say('No, not that.');await idle();await show('drop');},
 async hold(){await say('Draw a three step signup flow.');await begun();await say('Wait.');await wait(1500);const n=await shapes();await say('Make it five steps.');await idle();console.log('held at',n);await show('hold');},
 async more(){await say('Draw a three step signup flow.');await begun();await say('Also add a note that says needs email.');await idle();await show('also');},
 async other(){await say('Draw a detailed eight step order pipeline from cart to delivery.');await begun();await say('Draw a mind map about coffee with four branches.');await idle();await show('new request');},
 async mix(){await say('Draw a signup flow with five steps.');await wait(700);await say('For a mobile banking app.');await idle();await show('mix');},
 async stop(){await say('Draw a detailed eight step order pipeline from cart to delivery.');await begun();const t=await now();await hear('onStart');await hear('onInterim','Stop');await hear('onLull','Stop',await now());await p.waitForFunction(()=>!window.__board.busy());console.log('stopped after',Math.round(await now()-t),'ms');await hear('onFinal','Stop.',await now(),true);await show('stop');},
};
await cases[which]();const m=await p.evaluate(()=>window.__board.run('read_board',{}));console.log('   problems:',/PROBLEMS NOW: (.*)/.exec(typeof m==='string'?m:m.said)?.[1]||'none');await b.close();
