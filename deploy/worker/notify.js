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
/* 发给被回复留言者的主题（站主指定，两个「的」按原文保留）；管理员抄送仍用 REPLY_SUBJECT。 */
const GUEST_REPLY_SUBJECT = 'LOVE NESTの小窝上有人回复了你的的留言喵~';
const QQ_RE = /^\d{5,12}$/;
const MAX_RECIPIENTS = 50;
const BRAND_URL = 'https://love.lonelybing.top/';
const BRAND_NAME = 'LOVE NESTの小窝';
const EMAIL_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei',Arial,sans-serif";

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
/* Card markup plus two fully escaped 1,000-character messages stays below this limit. */
const MAX_HTML = 64_000;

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

/** A short, single-line inbox preview. User content is always escaped before it enters the HTML. */
function emailPreview(value, limit = 88) {
  const flat = String(value ?? '').replace(/\s+/g, ' ').trim();
  const characters = [...flat];
  return characters.length > limit ? `${characters.slice(0, limit).join('')}…` : flat;
}

function initialOf(value) {
  return [...String(value ?? '').trim()][0] || '匿';
}

/**
 * Shared, table-based email frame. Layout is inline so it survives clients that
 * strip <style>; the small media query only tightens spacing on phones.
 */
function renderEmail({ preheader, badge, title, subtitle, content, reason, cta = '回小窝看看' }) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${escapeHtml(title)}</title>
<style>
  @media only screen and (max-width: 620px) {
    .email-shell { padding: 18px 10px !important; }
    .email-pad { padding-left: 24px !important; padding-right: 24px !important; }
    .email-hero-title { font-size: 25px !important; }
    .email-cta { display: block !important; width: auto !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;width:100%;background-color:#f4ece2;color:#332d29;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#f4ece2;">${escapeHtml(preheader)}</div>
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="width:100%;margin:0;background-color:#f4ece2;border-collapse:collapse;">
  <tr>
    <td align="center" class="email-shell" style="padding:36px 16px;background-color:#f4ece2;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="620" style="width:100%;max-width:620px;background-color:#fffdf9;border:1px solid #e9dccf;border-radius:28px;border-collapse:separate;overflow:hidden;box-shadow:0 12px 32px rgba(104,70,48,0.08);">
        <tr><td colspan="2" height="6" style="height:6px;background-color:#c96f55;font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr>
          <td class="email-pad" style="padding:32px 40px 0 40px;">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;">
              <tr>
                <td align="left" valign="top" style="font-family:${EMAIL_FONT};">
                  <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                    <tr>
                      <td width="40" valign="middle" style="width:40px;">
                        <div style="width:40px;height:40px;line-height:40px;border-radius:13px;background-color:#c96f55;color:#fffdf9;font-family:Georgia,'Times New Roman',serif;font-size:23px;font-weight:700;text-align:center;">L</div>
                      </td>
                      <td valign="middle" style="padding-left:12px;font-family:${EMAIL_FONT};">
                        <div style="font-size:11px;line-height:16px;font-weight:700;letter-spacing:3px;color:#ad573f;">LOVE NEST</div>
                        <div style="margin-top:4px;font-size:12px;line-height:18px;letter-spacing:0.5px;color:#958577;">留言小邮局</div>
                      </td>
                    </tr>
                  </table>
                </td>
                <td align="right" valign="top" style="font-family:${EMAIL_FONT};">
                  <span style="display:inline-block;padding:6px 12px;border-radius:999px;background-color:#fbede5;border:1px solid #f2d7c8;color:#a95039;font-size:12px;line-height:18px;font-weight:700;letter-spacing:0.5px;white-space:nowrap;">${escapeHtml(badge)}</span>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td class="email-pad" style="padding:28px 40px 0 40px;">
            <h1 class="email-hero-title" style="margin:0;font-family:${EMAIL_FONT};font-size:30px;line-height:1.38;font-weight:700;letter-spacing:-0.4px;color:#2e2926;">${escapeHtml(title)}</h1>
            <p style="margin:12px 0 0;font-family:${EMAIL_FONT};font-size:15px;line-height:1.85;color:#776b61;">${escapeHtml(subtitle)}</p>
          </td>
        </tr>
        <tr>
          <td class="email-pad" style="padding:26px 40px 0 40px;">${content}</td>
        </tr>
        <tr>
          <td class="email-pad" style="padding:30px 40px 34px 40px;text-align:center;font-family:${EMAIL_FONT};">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" align="center" style="border-collapse:separate;">
              <tr>
                <td align="center" bgcolor="#c96f55" style="border-radius:999px;background-color:#c96f55;">
                  <a class="email-cta" href="${BRAND_URL}" target="_blank" style="display:inline-block;padding:13px 28px;border-radius:999px;font-family:${EMAIL_FONT};font-size:14px;line-height:20px;font-weight:700;letter-spacing:0.5px;color:#fffdf9;text-decoration:none;">${escapeHtml(cta)}&nbsp;&nbsp;→</a>
                </td>
              </tr>
            </table>
            <div style="height:1px;background-color:#efe3d7;font-size:0;line-height:0;margin:28px 0 18px 0;">&nbsp;</div>
            <p style="margin:0;font-family:${EMAIL_FONT};font-size:12px;line-height:1.9;color:#958779;">${escapeHtml(reason)}</p>
            <p style="margin:8px 0 0;font-family:${EMAIL_FONT};font-size:12px;line-height:1.9;color:#958779;"><a href="${BRAND_URL}" target="_blank" style="color:#ad573f;font-weight:700;text-decoration:none;">${BRAND_NAME}</a>&nbsp;·&nbsp;收藏每一句温柔</p>
            <p style="margin:8px 0 0;font-family:${EMAIL_FONT};font-size:11px;line-height:1.8;color:#b3a69a;">此邮件由系统自动发送</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/** One quoted passage: a soft paper card with a coloured spine and readable, pre-wrapped text. */
function renderMessageCard({ label, name, text, muted = false }) {
  const palette = muted
    ? { background: '#faf6f0', border: '#ebe1d5', spine: '#d5c3b2', label: '#978676', ink: '#695e55', name: '#62574f', size: '15px' }
    : { background: '#fff5ef', border: '#f2dccf', spine: '#d47a5f', label: '#a4513b', ink: '#332d29', name: '#2f2925', size: '17px' };
  return `<div style="font-family:${EMAIL_FONT};background-color:${palette.background};border:1px solid ${palette.border};border-left:4px solid ${palette.spine};border-radius:4px 18px 18px 4px;padding:19px 22px 21px 22px;">
  <div style="margin:0 0 10px 0;font-size:11px;line-height:17px;font-weight:700;letter-spacing:1.5px;color:${palette.label};">${escapeHtml(label)}</div>
  ${name ? `<div style="margin:0 0 8px 0;font-size:15px;line-height:1.65;font-weight:700;color:${palette.name};">${escapeHtml(name)}</div>` : ''}
  <div style="margin:0;font-size:${palette.size};line-height:1.85;color:${palette.ink};white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(text)}</div>
</div>`;
}

function renderReplyEmail({ replyName, replyText, parentName, parentText, parentLabel }) {
  return `${renderMessageCard({ label: '新的回复', name: replyName, text: replyText })}
<div style="height:20px;line-height:20px;font-size:0;">&nbsp;</div>
${renderMessageCard({ label: parentLabel, name: parentName, text: parentText, muted: true })}`;
}

function renderTestEmail() {
  const content = `<div style="font-family:${EMAIL_FONT};">
  <div style="background-color:#f3f8ee;border:1px solid #d9e8ce;border-radius:20px;padding:22px 24px;">
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;">
      <tr>
        <td width="52" valign="top" style="width:52px;">
          <div style="width:42px;height:42px;line-height:42px;border-radius:21px;background-color:#6e9a62;color:#ffffff;font-size:22px;font-weight:700;text-align:center;">&#10003;</div>
        </td>
        <td valign="top" style="padding-left:14px;font-family:${EMAIL_FONT};">
          <div style="font-size:16px;line-height:1.5;font-weight:700;color:#365332;">配置成功</div>
          <div style="margin-top:6px;font-size:14px;line-height:1.85;color:#52694c;">如果你看到这封邮件，说明 LOVE NEST 的 Resend 通知配置成功。</div>
        </td>
      </tr>
    </table>
  </div>
  <div style="margin-top:18px;background-color:#fff7f2;border:1px dashed #eac7b5;border-radius:16px;padding:16px 20px;">
    <div style="font-size:11px;line-height:17px;font-weight:700;letter-spacing:1.2px;color:#a4513b;">正式通知主题预览</div>
    <div style="margin-top:6px;font-size:15px;line-height:1.7;font-weight:700;color:#3a322d;">${escapeHtml(NOTIFY_SUBJECT)}</div>
  </div>
  <p style="margin:18px 2px 0;font-size:13px;line-height:1.85;color:#8f8176;">之后的新留言与回复，都会以这样清爽的卡片样式送达你的邮箱。</p>
</div>`;
  return renderEmail({
    preheader: '测试邮件 · LOVE NEST 的 Resend 通知配置成功。',
    badge: '投递测试',
    title: '邮件通道已接通',
    subtitle: '这是一封来自 LOVE NESTの小窝的测试邮件。',
    content,
    reason: '这是一封测试邮件，用于确认你的邮箱可以正常接收通知。',
    cta: '打开小窝',
  });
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
  const pending = status === 'pending';
  const bodyText = `${who}留言说:${message}`;
  const content = `<div style="font-family:${EMAIL_FONT};">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
    <tr>
      <td width="44" valign="middle" style="width:44px;">
        <div style="width:42px;height:42px;line-height:42px;border-radius:21px;background-color:#f6e2d7;color:#ad563f;font-size:18px;font-weight:700;text-align:center;">${escapeHtml(initialOf(who))}</div>
      </td>
      <td valign="middle" style="padding-left:12px;font-family:${EMAIL_FONT};">
        <div style="font-size:15px;line-height:1.6;font-weight:700;color:#302b27;">${escapeHtml(who)}<span style="font-weight:400;color:#8f7e71;">&nbsp;留言说</span></div>
        <div style="margin-top:3px;font-size:12px;line-height:1.6;color:#a08f82;">把想说的话，留在了小窝里。</div>
      </td>
    </tr>
  </table>
  <div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>
  ${renderMessageCard({ label: '留言内容', text: message })}
  ${pending ? `<div style="margin-top:16px;padding:13px 18px;background-color:#fff8e8;border:1px solid #f1dfb9;border-radius:14px;font-size:13px;line-height:1.8;color:#7c5b22;"><strong style="color:#6d4e1c;">待审核</strong>&nbsp;&nbsp;这条留言正在等待审核，通过后才会公开展示。</div>` : ''}
</div>`;
  const html = renderEmail({
    preheader: `${who} 留言说：${emailPreview(message)}`,
    badge: pending ? '待审核' : '新留言',
    title: '小窝里，多了一段新留言',
    subtitle: pending ? '有一条新留言已经送达，正在等待审核后与大家见面。' : '有人在留言板留下了一段话，快来查收这份心意吧。',
    content,
    reason: '你收到这封邮件，是因为小窝开启了新留言通知。',
  });
  return sendEmail(env, {
    from: DEFAULT_FROM,
    to,
    subject,
    html,
    text: bodyText + (pending ? '\n（这条留言正在等待审核）' : ''),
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
        subject: GUEST_REPLY_SUBJECT,
        text: `${replyName} 回复说:${replyText}\n\n—— 你之前的留言 ——\n${parentName}: ${parentText}`,
        html: renderEmail({
          preheader: `${replyName} 回复了你：${emailPreview(replyText)}`,
          badge: '新回复',
          title: `${replyName} 回复了你的留言`,
          subtitle: `${parentName}，你之前留下的话有了新的回音。`,
          content: renderReplyEmail({ replyName, replyText, parentName, parentText, parentLabel: '你之前的留言' }),
          reason: '你收到这封邮件，是因为有人在留言板回复了你的留言。',
        }),
      });
    }
    const adminTo = validRecipients(settings.to);
    if (adminTo) {
      jobs.push({
        to: adminTo,
        subject: REPLY_SUBJECT,
        text: `${replyName} 回复说:${replyText}\n\n—— 被回复的留言 ——\n${parentName}: ${parentText}`,
        html: renderEmail({
          preheader: `${replyName} 回复了 ${parentName}：${emailPreview(replyText)}`,
          badge: '留言新回复',
          title: '留言板上有了新的回复',
          subtitle: `${replyName} 回复了 ${parentName} 的留言，来看看这段新的对话。`,
          content: renderReplyEmail({ replyName, replyText, parentName, parentText, parentLabel: '被回复的留言' }),
          reason: '你收到这封邮件，是因为小窝开启了留言回复通知。',
        }),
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
      html: renderTestEmail(),
      text: '如果你看到这封邮件，说明 LOVE NEST 的 Resend 通知配置成功。正式的新留言通知主题：' + NOTIFY_SUBJECT,
    });
    return result.ok ? json({ ok: true, id: result.id }) : json({ error: result.error }, result.status || 502);
  }
  return json({ error: 'Not found' }, 404);
}
