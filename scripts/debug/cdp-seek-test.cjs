// 实测视频弹层进度条拖动是否回弹：
// 打开相册详情 → 点视频卡 → 等元数据 → 在进度条 70% 处按下并拖动 → 松手 →
// 连采 1.5s 内 played bar 宽度与 currentTime，看是否被刷回旧值。
const fs = require('fs'), http = require('http');
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const list = JSON.parse(await get('http://127.0.0.1:9333/json/list'));
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return { error: r.result.exceptionDetails.text };
    return r.result.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 932, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'https://love.lonelybing.top/album-detail.php?code=1796642579696' });
  await sleep(9000);

  // 点视频卡
  console.log('click:', await ev(`(()=>{const b=document.querySelector('.card[data-video-url] .play-btn');if(!b)return 'no play-btn';b.click();return 'ok';})()`));
  await sleep(6000);

  const meta = await ev(`(()=>{
    const v=document.querySelector('.video-modal video')||document.querySelector('#dplayer video');
    const bar=document.querySelector('.dplayer-bar-wrap')||document.querySelector('[class*=playedBarWrap]');
    if(!v||!bar) return {err:'no video/bar', html:document.body.innerHTML.length};
    const r=bar.getBoundingClientRect();
    return {dur:v.duration,rs:v.readyState,seekable:v.seekable.length?[v.seekable.start(0),v.seekable.end(0)]:null,
      bar:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)},
      played:(document.querySelector('.dplayer-played')||{}).style?.width||null};
  })()`);
  console.log('meta:', JSON.stringify(meta));
  if (meta && meta.bar) {
    const bx = meta.bar.x, by = meta.bar.y + Math.round(meta.bar.h / 2), bw = meta.bar.w;
    const x1 = bx + Math.round(bw * 0.2), x2 = bx + Math.round(bw * 0.7);
    const pt = (x, y, type) => ({ type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseMoved' && false ? 0 : 1 });
    await send('Input.dispatchMouseEvent', pt(x1, by, 'mousePressed'));
    for (let i = 1; i <= 6; i++) {
      await send('Input.dispatchMouseEvent', pt(x1 + (x2 - x1) * i / 6, by, 'mouseMoved'));
      await sleep(60);
    }
    await send('Input.dispatchMouseEvent', pt(x2, by, 'mouseReleased'));
    // 松手后连续采样
    const samples = [];
    for (let i = 0; i < 10; i++) {
      samples.push(await ev(`(()=>{const v=document.querySelector('.video-modal video')||document.querySelector('#dplayer video');
        const p=document.querySelector('.dplayer-played');
        return JSON.stringify({t:+v.currentTime.toFixed(2),w:p?p.style.width:null});})()`));
      await sleep(150);
    }
    console.log('samples:', samples.join(' | '));
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('.build/album-seek-test.png', Buffer.from(shot.result.data, 'base64'));
  ws.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
