import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-live-'));
const port = 9399 + Math.floor(Math.random() * 50);
const browser = spawn(edge, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions', '--remote-allow-origins=*', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });

let ready = false;
for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${port}/json/version`); ready = true; break; } catch { await delay(250); } }
if (!ready) { console.log('no cdp'); process.exit(1); }
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const cdp = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.text }; return r.result?.result?.value; };

await cdp('Page.enable'); await cdp('Runtime.enable');
await cdp('Page.navigate', { url: 'https://love.lonelybing.top/lovelist.php' });
await delay(9000);

console.log('A', JSON.stringify(await evaluate(`(async()=>{try{const r=await fetch('api/site-content',{headers:{Accept:'application/json'}});const j=await r.json();return {status:r.status,code:j.code,loc:j.location||j.data?.location}}catch(e){return {err:String(e)}}})()`)));
console.log('B', JSON.stringify(await evaluate(`(async()=>{try{const u=new URL('services/weather.php',window.location.origin);u.searchParams.set('mode','ip');u.searchParams.set('lng',114.492875);u.searchParams.set('lat',36.636434);const r=await fetch(u.toString(),{headers:{Accept:'application/json'}});const j=await r.json();return {status:r.status,code:j.code,data:j.data}}catch(e){return {err:String(e)}}})()`)));
console.log('C', JSON.stringify(await evaluate(`(async()=>{applyLoverWeather({coords:[114.492875,36.636434],city:'邯郸市',label:'丛台区'},'left');await new Promise(r=>setTimeout(r,3000));return {icon:document.getElementById('lover-left-weather-icon')?.className,label:document.getElementById('lover-left-location')?.textContent}})()`)));
console.log('D', JSON.stringify(await evaluate(`typeof hydrateLoversWeather`)));
ws.close(); browser.kill();
