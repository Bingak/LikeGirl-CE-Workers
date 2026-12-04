import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-live5-'));
const port = 9580 + Math.floor(Math.random() * 40);
const url = 'https://love.lonelybing.top/lovelist.php';
const browser = spawn(edge, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions', '--remote-allow-origins=*', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, url], { stdio: 'ignore', windowsHide: true });
for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/json/version`); break; } catch { await delay(250); } }
await delay(15000);
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find(t => t.type === 'page' && /lovelist/.test(t.url)) || targets.find(t => t.type === 'page');
console.log('target', page && page.url);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const cdp = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? (r.result?.exceptionDetails ? 'EXC:' + r.result.exceptionDetails.text : undefined); };
await cdp('Runtime.enable');
console.log('ready', await evaluate(`document.readyState`));
console.log('lgmap', await evaluate(`typeof window.LGMap`));
console.log('panel', JSON.stringify(await evaluate(`({name:document.getElementById('lover-left-name')?.textContent,loc:document.getElementById('lover-left-location')?.textContent,icon:document.getElementById('lover-left-weather-icon')?.className,rname:document.getElementById('lover-right-name')?.textContent,rloc:document.getElementById('lover-right-location')?.textContent,ravatar:document.getElementById('lover-right-avatar')?.getAttribute('src')})`)));
ws.close(); browser.kill();
