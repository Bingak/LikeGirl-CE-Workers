/**
 * Resend email notification helper.
 *
 * Official API: POST https://api.resend.com/emails
 *   Authorization: Bearer re_xxx
 *   Content-Type: application/json
 *   Body: { from, to, subject, html?, text? }   (to: string or up to 50 strings)
 *   Success: { id: "..." }   Errors: { name, message, statusCode? }
 *   Optional Idempotency-Key header: unique per request, 24h expiry, max 256 chars.
 *
 * The API key is stored as a Worker secret (RESEND_API_KEY); the sender and
 * recipient addresses plus the on/off switch live in D1 settings (notifySettings) so
 * the admin can edit them without a redeploy.
 */

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
});

const EMAIL_RE = /^[^\u0000-\u001f\s@<>]+@[^\u0000-\u001f\s@<>]+\.[^\u0000-\u001f\s@<>]+$/;
const extractEmail = (value) => String(value ?? '').replace(/^.*<\s*([^>]+?)\s*>$/, '$1').trim();
const SETTINGS_KEY = 'notifySettings';
const DEFAULT_FROM = 'LOVE NEST <support@lonelybing.top>';
const NOTIFY_SUBJECT = 'LOVE NESTの小窝上有新留言了喵~';
const REPLY_SUBJECT = 'LOVE NESTの小窝上有人回复了某人的留言喵~';
const QQ_RE = /^\d{5,12}$/;
const MAX_RECIPIENTS = 50;

/** 收件人支持多个：英文/中文逗号、分号或空白分隔，最多 50 个。 */
export function parseRecipients(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/[,;，；\s]+/);
  return list.map((item) => String(item || '').trim()).filter(Boolean);
}

function validRecipients(value) {
  const list = parseRecipients(value);
  if (!list.length || list.length > MAX_RECIPIENTS) return null;
  for (const item of list) if (!EMAIL_RE.test(extractEmail(item))) return null;
  return list.map((item) => extractEmail(item));
}
const MAX_HTML = 20_000;

export function parseNotifySettings(value) {
  const raw = typeof value === 'string' ? (() => { try { return JSON.parse(value); } catch { return null; } })() : value;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw;
}

export async function readNotifySettings(env) {
  if (!env.DB) return {};
  try {
    const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(SETTINGS_KEY).first();
    return parseNotifySettings(row?.value);
  } catch { return {}; }
}

export async function writeNotifySettings(env, settings) {
  if (!env.DB) throw new Error('通知配置存储不可用');
  await env.DB.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(SETTINGS_KEY, JSON.stringify(settings)).run();
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Send one email through Resend. Returns {ok,id} or {ok:false,error,status}. */
export async function sendEmail(env, { from, to, subject, html, text, idempotencyKey }) {
  const apiKey = env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: 'RESEND_API_KEY 未配置', status: 503 };
  if (typeof from !== 'string' || !EMAIL_RE.test(extractEmail(from)) || from.length > 200) return { ok: false, error: '发件邮箱格式不正确', status: 400 };
  const recipients = Array.isArray(to) ? to : [to];
  if (!recipients.length || recipients.length > 50 || recipients.some((r) => typeof r !== 'string' || !EMAIL_RE.test(r))) return { ok: false, error: '收件邮箱格式不正确', status: 400 };
  if (typeof subject !== 'string' || !subject.trim() || subject.length > 200) return { ok: false, error: '邮件主题无效', status: 400 };
  const body = { from, to: recipients, subject: subject.trim(), text: typeof text === 'string' ? text.slice(0, MAX_HTML) : undefined };
  if (typeof html === 'string' && html) body.html = html.slice(0, MAX_HTML);
  let response;
  try {
    const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };
    if (idempotencyKey) headers['Idempotency-Key'] = String(idempotencyKey).slice(0, 256);
    response = await fetch('https://api.resend.com/emails', { method: 'POST', headers, body: JSON.stringify(body) });
  } catch (error) {
    return { ok: false, error: `Resend 请求失败：${String(error?.message || error).slice(0, 120)}`, status: 502 };
  }
  let result = null;
  try { result = await response.json(); } catch { /* keep null */ }
  if (!response.ok) {
    const detail = result?.message || result?.error || `HTTP ${response.status}`;
    return { ok: false, error: `Resend 拒绝发送：${String(detail).slice(0, 200)}`, status: 502 };
  }
  return { ok: true, id: result?.id || '', status: response.status };
}

/** Notify the configured recipient about a newly submitted comment. Failures never block the comment. */
export async function notifyNewComment(env, { targetType, targetId, name, text, status }) {
  const settings = await readNotifySettings(env);
  if (settings.enabled !== true) return { skipped: true };
  const to = validRecipients(settings.to);
  if (!to) return { skipped: true };
  const who = String(name || '匿名').trim() || '匿名';
  const message = String(text ?? '').trim();
  // 邮件模板由站主指定：主题固定，正文就是「xxx留言说:xxxxx」。
  const subject = NOTIFY_SUBJECT;
  const pendingNote = status === 'pending' ? '（这条留言正在等待审核）' : '';
  const bodyText = `${who}留言说:${message}`;
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;line-height:1.8;color:#33322f;background:#fffaf8;padding:24px 26px;border-radius:16px">
  <div style="font-size:13px;letter-spacing:.08em;color:#b07d68;text-transform:uppercase">LOVE NEST</div>
  <p style="margin:14px 0 0;font-size:15px"><strong>${escapeHtml(who)}</strong>留言说:</p>
  <blockquote style="margin:10px 0 0;padding:12px 14px;border-left:3px solid #e7a48c;background:#fff4ef;border-radius:0 10px 10px 0;color:#3a3532;white-space:pre-wrap">${escapeHtml(message)}</blockquote>
  ${pendingNote ? `<p style="margin:12px 0 0;color:#b07d68;font-size:12px">${pendingNote}</p>` : ''}
  <p style="margin:18px 0 0;color:#a8a29b;font-size:12px">来自 LOVE NESTの小窝 · <a href="https://love.lonelybing.top" style="color:#cc785f;text-decoration:none">love.lonelybing.top</a></p>
</div>`;
  return sendEmail(env, {
    from: DEFAULT_FROM,
    to,
    subject,
    html,
    text: bodyText + (status === 'pending' ? '\n（这条留言正在等待审核）' : ''),
    idempotencyKey: `lg-comment-${targetType}-${targetId}-${Date.now()}`,
  });
}

/** Notify the guest (by QQ email) and the admin recipient when a guestbook reply is published. */
export async function notifyMessageReply(env, { reply, parent }) {
  try {
    const settings = await readNotifySettings(env);
    if (settings.enabled !== true) return { skipped: true };
    const from = DEFAULT_FROM;
    const replyName = String(reply?.name || '匿名').trim() || '匿名';
    const replyText = String(reply?.text ?? '').trim();
    const parentText = String(parent?.text ?? '').trim();
    const parentName = String(parent?.name || '匿名').trim() || '匿名';
    const jobs = [];
    const qq = String(parent?.qq ?? '').trim();
    if (QQ_RE.test(qq)) {
      jobs.push({
        to: [`${qq}@qq.com`],
        subject: REPLY_SUBJECT,
        text: `${replyName} 回复说:${replyText}\n\n—— 你之前的留言 ——\n${parentName}: ${parentText}`,
        html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;line-height:1.8;color:#33322f;background:#fffaf8;padding:24px 26px;border-radius:16px">
  <div style="font-size:13px;letter-spacing:.08em;color:#b07d68;text-transform:uppercase">LOVE NEST</div>
  <p style="margin:14px 0 0;font-size:15px"><strong>${escapeHtml(replyName)}</strong> 回复说:</p>
  <blockquote style="margin:10px 0 0;padding:12px 14px;border-left:3px solid #e7a48c;background:#fff4ef;border-radius:0 10px 10px 0;color:#3a3532;white-space:pre-wrap">${escapeHtml(replyText)}</blockquote>
  <p style="margin:16px 0 0;color:#a8a29b;font-size:12px">你之前的留言</p>
  <blockquote style="margin:6px 0 0;padding:10px 12px;border-left:3px solid #e5e0d8;background:#fbf8f4;border-radius:0 10px 10px 0;color:#7d776f;white-space:pre-wrap">${escapeHtml(parentName)}: ${escapeHtml(parentText)}</blockquote>
  <p style="margin:18px 0 0;color:#a8a29b;font-size:12px">来自 LOVE NESTの小窝 · <a href="https://love.lonelybing.top" style="color:#cc785f;text-decoration:none">love.lonelybing.top</a></p>
</div>`,
      });
    }
    const adminTo = validRecipients(settings.to);
    if (adminTo) {
      jobs.push({
        to: adminTo,
        subject: REPLY_SUBJECT,
        text: `${replyName} 回复说:${replyText}\n\n—— 被回复的留言 ——\n${parentName}: ${parentText}`,
        html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;line-height:1.8;color:#33322f;background:#fffaf8;padding:24px 26px;border-radius:16px">
  <div style="font-size:13px;letter-spacing:.08em;color:#b07d68;text-transform:uppercase">LOVE NEST</div>
  <p style="margin:14px 0 0;font-size:15px"><strong>${escapeHtml(replyName)}</strong> 回复说:</p>
  <blockquote style="margin:10px 0 0;padding:12px 14px;border-left:3px solid #e7a48c;background:#fff4ef;border-radius:0 10px 10px 0;color:#3a3532;white-space:pre-wrap">${escapeHtml(replyText)}</blockquote>
  <p style="margin:16px 0 0;color:#a8a29b;font-size:12px">被回复的留言</p>
  <blockquote style="margin:6px 0 0;padding:10px 12px;border-left:3px solid #e5e0d8;background:#fbf8f4;border-radius:0 10px 10px 0;color:#7d776f;white-space:pre-wrap">${escapeHtml(parentName)}: ${escapeHtml(parentText)}</blockquote>
  <p style="margin:18px 0 0;color:#a8a29b;font-size:12px">来自 LOVE NESTの小窝 · <a href="https://love.lonelybing.top" style="color:#cc785f;text-decoration:none">love.lonelybing.top</a></p>
</div>`,
      });
    }
    if (!jobs.length) return { skipped: true };
    const results = [];
    for (const job of jobs) {
      results.push(await sendEmail(env, { from, ...job, idempotencyKey: `lg-reply-${String(reply?.id || Date.now())}-${job.to.join(',')}` }));
    }
    return { sent: results.filter((item) => item.ok).length, results };
  } catch { return { skipped: true }; }
}

/** Admin API: GET/PUT settings, POST test email. Path is checked before calling. */
export async function handleNotifyAdmin(request, env) {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/api/admin/notify')) return null;
  const method = request.method;
  if (path === '/api/admin/notify') {
    if (method === 'GET') {
      const settings = await readNotifySettings(env);
      return json({ enabled: settings.enabled === true, to: typeof settings.to === 'string' ? settings.to : '', configured: !!env.RESEND_API_KEY });
    }
    if (method !== 'PUT') return json({ error: 'Method not allowed' }, 405, { Allow: 'GET, PUT' });
    let body; try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: '配置无效' }, 400);
    const allowed = ['enabled', 'from', 'to'];
    if (Object.keys(body).some((key) => !allowed.includes(key))) return json({ error: '配置包含未知字段' }, 400);
    if (typeof body.enabled !== 'boolean') return json({ error: '启用状态必须是布尔值' }, 400);
    const to = typeof body.to === 'string' ? body.to.trim() : '';
    if (to.length > 1000) return json({ error: '收件地址过长' }, 400);
    const toList = parseRecipients(to);
    if (toList.length > MAX_RECIPIENTS) return json({ error: '收件人最多 50 个' }, 400);
    if (to && !validRecipients(to)) return json({ error: '请填写有效的收件邮箱，多个地址用英文逗号分隔' }, 400);
    await writeNotifySettings(env, { enabled: body.enabled, to });
    return json({ ok: true, enabled: body.enabled, to });
  }
  if (path === '/api/admin/notify/test') {
    if (method !== 'POST') return json({ error: 'Method not allowed' }, 405, { Allow: 'POST' });
    const settings = await readNotifySettings(env);
    const result = await sendEmail(env, {
      from: DEFAULT_FROM,
      to: validRecipients(settings.to) || '',
      subject: '【测试】LOVE NEST 通知已发送成功',
      html: '<p>如果你看到这封邮件，说明 LOVE NEST 的 Resend 通知配置成功。</p><p style="color:#888;font-size:12px">正式的新留言通知主题为：' + NOTIFY_SUBJECT + '</p>',
      text: '如果你看到这封邮件，说明 LOVE NEST 的 Resend 通知配置成功。正式的新留言通知主题：' + NOTIFY_SUBJECT,
    });
    return result.ok ? json({ ok: true, id: result.id }) : json({ error: result.error }, result.status || 502);
  }
  return json({ error: 'Not found' }, 404);
}
