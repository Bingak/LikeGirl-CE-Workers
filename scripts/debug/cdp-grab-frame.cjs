const http = require('http');
const fs = require('fs');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = process.argv[2] || '9333';
const SRC = process.argv[3];
const OUT = process.argv[4];
const SEEK = parseFloat(process.argv[5] || '0.2');
(async () => {
  const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: 'https://love.lonelybing.top/about.php' });
  await sleep(4000);
  const st = await send('Runtime.evaluate', {
    expression: `(async()=>{
      const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
      const v=document.createElement('video');
      v.muted=true;v.playsInline=true;v.preload='auto';v.crossOrigin='anonymous';
      v.src=${JSON.stringify(SRC)};
      v.style.cssText='position:fixed;left:-9999px;width:200px';
      document.body.appendChild(v);
      const ok=await new Promise(res=>{
        let done=false;const fin=(r)=>{if(!done){done=true;res(r);}};
        v.addEventListener('loadeddata',()=>fin('loadeddata'),{once:true});
        v.addEventListener('error',()=>fin('error:'+(v.error&&v.error.code)),{once:true});
        setTimeout(()=>fin('timeout'),25000);
      });
      if(ok!=='loadeddata') return JSON.stringify({fail:ok,rs:v.readyState});
      try{ v.currentTime=${SEEK}; }catch(e){}
      await wait(1200);
      const c=document.createElement('canvas');
      c.width=v.videoWidth;c.height=v.videoHeight;
      c.getContext('2d').drawImage(v,0,0,c.width,c.height);
      const data=c.toDataURL('image/jpeg',0.86);
      return JSON.stringify({w:c.width,h:c.height,dur:isFinite(v.duration)?+v.duration.toFixed(2):null,data});
    })()`, returnByValue: true, awaitPromise: true
  });
  const raw = st.result.result.value;
  if (typeof raw !== 'string') { console.log('bad', JSON.stringify(st.result).slice(0,300)); ws.close(); return; }
  const obj = JSON.parse(raw);
  if (obj.fail) { console.log('FAIL', raw); ws.close(); return; }
  const b64 = obj.data.split(',')[1];
  fs.writeFileSync(OUT, Buffer.from(b64, 'base64'));
  console.log(JSON.stringify({ w: obj.w, h: obj.h, dur: obj.dur, bytes: Buffer.from(b64, 'base64').length, out: OUT }));
  ws.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
