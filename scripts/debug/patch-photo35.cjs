// 给 id=35 的视频补静态封面与时长：
//   1) 改线上 D1 的 photos 分块（.build/photos-live.json 是刚 dump 下来的真值）
//   2) 同步改仓库快照 site/data/content/photos.json（构建兜底用）
//   3) 产出 .build/patch-photo35.sql 供 wrangler d1 execute 执行
const fs = require('fs');

const COVER = '/uploads/video-cover-1797836580778.webp';
const DURATION = '00:17';

function patch(list) {
  const target = list.find(p => Number(p.id) === 35);
  if (!target) throw new Error('id=35 not found');
  if (!/\.webm$/i.test(String(target.photo_url))) throw new Error('id=35 is not the expected webm');
  target.photo_thumb = COVER;
  target.VideoCover = COVER;
  target.video_cover = COVER;
  target.thumbUrl = COVER;
  target.video_duration = DURATION;
  target.duration = DURATION;
  return target;
}

// --- 线上真值
const raw = fs.readFileSync('.build/photos-live.json', 'utf8');
const live = JSON.parse(raw.slice(raw.indexOf('[')))[0].results[0].value;
const liveList = JSON.parse(live);
const liveTarget = patch(liveList);
const json = JSON.stringify(liveList).replace(/'/g, "''");
const sql = `UPDATE content SET value = '${json}', updated_at = '${new Date().toISOString()}' WHERE section = 'photos';\n`;
fs.writeFileSync('.build/patch-photo35.sql', sql);

// --- 仓库快照
const snapFile = 'site/data/content/photos.json';
const snapList = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
patch(snapList);
fs.writeFileSync(snapFile, JSON.stringify(snapList, null, 2) + '\n');

console.log(JSON.stringify({
  liveCount: liveList.length,
  snapCount: snapList.length,
  patched: liveTarget,
  sqlBytes: sql.length,
}, null, 2));
