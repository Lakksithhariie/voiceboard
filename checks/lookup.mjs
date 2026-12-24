// Web lookup beside a drawing. Usage: node checks/lookup.mjs <port> <key> [model]
import {createRequire} from 'module';const {chromium}=createRequire(import.meta.url)('playwright');const [,,port,key,model]=process.argv;
const b=await chromium.launch(),p=await b.newPage({viewport:{width:1440,height:860}});p.on('pageerror',e=>console.log('PAGEERR',e.message));
await p.addInitScript(m=>{localStorage.setItem('history','1');if(m){localStorage.setItem('provider','opencode');localStorage.setItem('models',JSON.stringify({opencode:m}))}},model);await p.goto('http://127.0.0.1:'+port);await p.waitForFunction(()=>window.__board?.native);await p.waitForTimeout(400);
await p.click('button[aria-label="Settings"]');await p.waitForTimeout(250);await p.getByRole('button',{name:'Set up'}).click();
for(const k of ['wrong-key-000000',key]){await p.fill('input[aria-label="TinyFish key"]',k);await p.click('.device button[aria-label="Save key"]');await p.waitForTimeout(900);console.log('settings:',(await p.innerText('#bar-settings')).split('\n').slice(-3).join(' | '));if(k!==key&&process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/web.png'})}
await p.click('button[aria-label="Settings"]');
await p.evaluate(()=>window.__board.run('create_diagram',{title:'Web app',direction:'right',nodes:[{id:'web',label:'Web app'},{id:'cache',label:'Zed Cache'},{id:'db',label:'Postgres'}],edges:[{from:'web',to:'cache'},{from:'cache',to:'db'}]}));
const t0=Date.now(),at=()=>Date.now()-t0,words=()=>p.evaluate(()=>window.__board.api.getSceneElements().filter(e=>e.text).map(e=>e.text.replace(/\n/g,' ')));
const ask=t=>p.evaluate(t=>window.__board.ears().onFinal(t,performance.now(),true),t),idle=()=>p.waitForFunction(()=>!window.__board.busy(),null,{timeout:40000});
await ask('Look up what Zed Cache Pro costs right now and add it as a note next to the cache.');await p.waitForTimeout(300);await idle();console.log('main request free again after',at(),'ms');
const u=Date.now();await ask('Make the Postgres box green.');await p.waitForTimeout(200);await idle();console.log('drawing meanwhile took',Date.now()-u,'ms, lookup still running:',await p.locator('.job').count()>0);
await p.waitForFunction(()=>!document.querySelector('.job'),null,{timeout:45000});console.log('lookup done after',at(),'ms\n  words:',(await words()).join(' | '),'\n  chat:',(await p.evaluate(()=>[...document.querySelectorAll('.msg')].map(e=>e.innerText.trim().replace(/\s+/g,' ')))).join(' / '));
if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/web2.png'});await b.close();
