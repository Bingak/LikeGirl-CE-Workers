import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-live2-'));
const port = 9450 + Math.floor(Math.random() * 40);
const browser = spawn(edge, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions', '--remote-allow-origins=*', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${port}/json/version`); break; } catch { await delay(250); } }
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const logs = [];
ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 200));
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300));
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const cdp = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? (r.result?.exceptionDetails ? 'EXC:' + r.result.exceptionDetails.text : undefined); };

await cdp('Page.enable'); await cdp('Runtime.enable');
await cdp('Page.navigate', { url: 'https://love.lonelybing.top/lovelist.php' });
await delay(12000);
console.log('1', JSON.stringify(await evaluate(`({lovers:(window.LGMAP_CONFIG&&window.LGMAP_CONFIG.lovers||[]).length,base:(window.LG_CONFIG&&window.LG_CONFIG.siteBase)||'',ready:typeof window.LGMAP_DATA_READY,script:[...document.scripts].filter(s=>/lg-map/.test(s.src)).map(s=>s.src)})`)));
console.log('2', JSON.stringify(await evaluate(`(async()=>{const base=(window.LG_CONFIG&&window.LG_CONFIG.siteBase)||'';const u=new URL(base+'services/weather.php',window.location.origin);u.searchParams.set('mode','ip');u.searchParams.set('lng','114.492875');u.searchParams.set('lat','36.636434');u.searchParams.set('city','邯郸市');const r=await fetch(u.toString(),{headers:{Accept:'application/json'}});const j=await r.json();return {url:u.toString(),status:r.status,code:j.code,icon:j.data&&j.data.icon}})()`)));
console.log('3', JSON.stringify(await evaluate(`({icon:document.getElementById('lover-left-weather-icon').className,label:document.getElementById('lover-left-location').textContent,name:document.getElementById('lover-left-name').textContent})`)));
console.log('logs', JSON.stringify(logs.slice(0, 8)));
ws.close(); browser.kill();
