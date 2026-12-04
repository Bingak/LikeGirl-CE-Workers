import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-ov-'));
const port = 9620 + Math.floor(Math.random() * 30);
const url = 'https://love.lonelybing.top/lovelist.php';
const browser = spawn(edge, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions', '--remote-allow-origins=*', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, url], { stdio: 'ignore', windowsHide: true });
for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/json/version`); break; } catch { await delay(250); } }
await delay(14000);
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find(t => t.type === 'page' && /lovelist/.test(t.url)) || targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const cdp = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? (r.result?.exceptionDetails ? 'EXC:' + r.result.exceptionDetails.text : undefined); };
await cdp('Runtime.enable');
const probe = `(function(){
  const c = document.querySelector('.love-distance-center').getBoundingClientRect();
  const l = document.querySelector('#lover-left-meta span').getBoundingClientRect();
  const r = document.querySelector('#lover-right-meta span').getBoundingClientRect();
  const ov = (a,b)=> !(a.right<=b.left || a.left>=b.right);
  return {w:innerWidth, leftOverlap:ov(l,c), rightOverlap:ov(r,c), leftText:document.querySelector('#lover-left-meta span').textContent, rightText:document.querySelector('#lover-right-meta span').textContent};
})()`;
for (const width of [1440, 660, 390]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    await delay(1200);
    console.log(width, JSON.stringify(await evaluate(probe)));
}
ws.close(); browser.kill();
