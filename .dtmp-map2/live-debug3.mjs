import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-live3-'));
const port = 9490 + Math.floor(Math.random() * 40);
const browser = spawn(edge, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions', '--remote-allow-origins=*', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${port}/json/version`); break; } catch { await delay(250); } }
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const cdp = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? (r.result?.exceptionDetails ? 'EXC:' + r.result.exceptionDetails.text : undefined); };

await cdp('Page.enable'); await cdp('Runtime.enable');
await cdp('Page.navigate', { url: 'https://love.lonelybing.top/lovelist.php' });
await delay(12000);
console.log('href', await evaluate(`location.href`));
console.log('scripts', JSON.stringify(await evaluate(`[...document.querySelectorAll('script[src]')].map(s=>s.getAttribute('src')).filter(Boolean).slice(0,40)`)));
console.log('lgmap', await evaluate(`typeof window.LGMap`));
console.log('mapdiv', JSON.stringify(await evaluate(`(function(){var d=document.getElementById('missing-pets-map');return d?{children:d.children.length,cls:d.className}:null})()`)));
console.log('names', JSON.stringify(await evaluate(`({l:document.getElementById('lover-left-name').textContent,r:document.getElementById('lover-right-name').textContent,ll:document.getElementById('lover-left-location').textContent})`)));
ws.close(); browser.kill();
