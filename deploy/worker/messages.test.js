import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Messages, handleMessageAdmin, handleMessageList, handleMessageSubmit } from './messages.js';

const origin = 'https://love.lonelybing.top';
function fixture() {
  const objects = new Map();
  const env = { MESSAGES: { idFromName: name => name, get(name) {
    if (!objects.has(name)) {
      const db = new DatabaseSync(':memory:');
      objects.set(name, new Messages({ storage: {
        transactionSync(fn) { return fn(); },
        sql: { exec(query, ...values) {
          if (/^SELECT/i.test(query)) return { toArray: () => db.prepare(query).all(...values) };
          if (!values.length) return db.exec(query);
          return { rowsWritten: db.prepare(query).run(...values).changes };
        } }
      } }));
    }
    return { fetch: (url, init) => objects.get(name).fetch(new Request(url, init)) };
  } } };
  return env;
}
function submit(env, fields, ip = '192.0.2.1') {
  const body = new URLSearchParams(fields);
  return handleMessageSubmit(new Request(`${origin}/services/message.php`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'CF-Connecting-IP': ip }, body
  }), env);
}

test('public message submit persists and appears in list, with replies', async () => {
  const env = fixture();
  const created = await submit(env, { name: '访客', text: '你好', city: '邯郸', weather: '晴', lat: '36.6', lng: '114.5' });
  assert.equal(created.status, 200);
  const result = await created.json();
  assert.equal(result.Status, true);
  assert.equal(result.data.pending, false);
  const parentId = result.data.id;
  let list = await (await handleMessageList(new Request(`${origin}/services/message-list.php?action=list`), env)).json();
  assert.equal(list.data.items.length, 1);
  assert.equal(list.data.items[0].text, '你好');
  assert.equal(list.data.items[0].city, '邯郸');
  const reply = await submit(env, { name: '回复者', text: '回复', parent_id: parentId }, '192.0.2.2');
  assert.equal((await reply.json()).Status, true);
  const replies = await (await handleMessageList(new Request(`${origin}/services/message-list.php?action=replies&parent_id=${parentId}`), env)).json();
  assert.equal(replies.data.items.length, 1);
  assert.equal(replies.data.items[0].text, '回复');
  assert.deepEqual(Object.keys(replies.data).sort(), ['count', 'items', 'pagination', 'parent', 'replies']);
  assert.equal(replies.data.parent.id, parentId);
  assert.equal(replies.data.replies[0].text, '回复');
  assert.equal(replies.data.count, 1);
  assert.equal(replies.data.pagination.total, 1);
  assert.equal(replies.data.pagination.has_more, false);
});

test('public message list uses live projection content and hides tombstoned ids', async () => {
  const env = fixture();
  const created = await submit(env, { name: '动态', text: '替换基线' });
  const id = (await created.json()).data.id;
  const projection = { 'messages-list-all': { data: { items: [{ id: 'static-1', text: '新版快照', parent_id: null }, { id: id, text: '旧版快照', parent_id: null }] } } };
  const response = await handleMessageList(new Request(`${origin}/services/message-list.php`), env, projection);
  const rows = (await response.json()).data.items;
  assert.deepEqual(rows.map((row) => row.text), ['新版快照', '替换基线']);
});

test('moderation holds new messages until approved and can reject them', async () => {
  const env = fixture();
  const cookieResponse = await import('./git-admin.js').then(({ handleGitAdmin }) => handleGitAdmin(new Request('https://example.test/api/admin/login', {
    method: 'POST', headers: { Origin: 'https://example.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'bing', password: 'bing-pass', captchaToken: 'x', captchaAnswer: '0000' })
  }), { ADMIN_SESSION_SECRET: 'test-session-secret', ADMIN_BING_PASS: 'bing-pass' }));
  assert.equal(cookieResponse.status, 400);
  const adminEnv = { ...env, ADMIN_SESSION_SECRET: 'test-session-secret', ADMIN_BING_PASS: 'bing-pass' };
  const { handleGitAdmin } = await import('./git-admin.js');
  const challengeResponse = await handleGitAdmin(new Request('https://example.test/api/admin/captcha'), adminEnv);
  const { token, svg } = await challengeResponse.json();
  const digits = [...svg.matchAll(/>([0-9])</g)].map((match) => match[1]).join('');
  const login = await handleGitAdmin(new Request('https://example.test/api/admin/login', {
    method: 'POST', headers: { Origin: 'https://example.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'bing', password: 'bing-pass', captchaToken: token, captchaAnswer: digits }),
  }), adminEnv);
  assert.equal(login.status, 200);
  const cookie = login.headers.get('Set-Cookie').split(';')[0];
  const headers = { Origin: 'https://example.test', Cookie: cookie, 'Content-Type': 'application/json' };
  const enable = await handleGitAdmin(new Request('https://example.test/api/admin/messages/config', { method: 'PUT', headers, body: JSON.stringify({ enabled: true }) }), adminEnv);
  assert.deepEqual(await enable.json(), { ok: true, enabled: true });
  const held = await submit(adminEnv, { text: '待审核留言' });
  const heldData = await held.json();
  assert.equal(heldData.data.pending, true);
  let list = await (await handleMessageList(new Request(`${origin}/services/message-list.php`), adminEnv)).json();
  assert.equal(list.data.items.length, 0);
  const pending = await handleGitAdmin(new Request('https://example.test/api/admin/messages/pending', { headers: { Origin: 'https://example.test', Cookie: cookie } }), adminEnv);
  const pendingData = await pending.json();
  assert.equal(pendingData.items.length, 1);
  assert.equal(pendingData.moderationEnabled, true);
  const approve = await handleGitAdmin(new Request('https://example.test/api/admin/messages/review', { method: 'POST', headers, body: JSON.stringify({ id: heldData.data.id, action: 'approve' }) }), adminEnv);
  assert.equal((await approve.json()).ok, true);
  list = await (await handleMessageList(new Request(`${origin}/services/message-list.php`), adminEnv)).json();
  assert.equal(list.data.items.length, 1);
  const rejectSubmit = await submit(adminEnv, { text: '拒绝留言' }, '192.0.2.9');
  const rejectId = (await rejectSubmit.json()).data.id;
  const reject = await handleGitAdmin(new Request('https://example.test/api/admin/messages/review', { method: 'POST', headers, body: JSON.stringify({ id: rejectId, action: 'reject' }) }), adminEnv);
  assert.equal((await reject.json()).ok, true);
  const pendingAfter = await handleGitAdmin(new Request('https://example.test/api/admin/messages/pending', { headers: { Origin: 'https://example.test', Cookie: cookie } }), adminEnv);
  assert.equal((await pendingAfter.json()).items.length, 0);
});

test('admin /messages/all returns every stored message including pending ones', async () => {
  const env = fixture();
  const { handleGitAdmin } = await import('./git-admin.js');
  const adminEnv = { ...env, ADMIN_SESSION_SECRET: 'test-session-secret', ADMIN_BING_PASS: 'bing-pass', ADMIN_YOREN_PASS: 'yoren-pass' };
  const challengeResponse = await handleGitAdmin(new Request('https://example.test/api/admin/captcha'), adminEnv);
  const { token, svg } = await challengeResponse.json();
  const digits = [...svg.matchAll(/>([0-9])</g)].map((m) => m[1]).join('');
  const login = await handleGitAdmin(new Request('https://example.test/api/admin/login', {
    method: 'POST', headers: { Origin: 'https://example.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'bing', password: 'bing-pass', captchaToken: token, captchaAnswer: digits }),
  }), adminEnv);
  assert.equal(login.status, 200);
  const cookie = login.headers.get('Set-Cookie').split(';')[0];

  // Submit one live message and one held for moderation.
  const live = await submit(adminEnv, { name: '访客', text: '公开留言', city: '邯郸', weather: '晴' });
  const liveId = (await live.json()).data.id;
  const config = await handleGitAdmin(new Request('https://example.test/api/admin/messages/config', {
    method: 'PUT', headers: { Origin: 'https://example.test', Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }),
  }), adminEnv);
  assert.equal(config.status, 200);
  const held = await submit(adminEnv, { name: '匿名', text: '待审核留言' }, '192.0.2.3');
  const heldId = (await held.json()).data.id;

  let res = await handleGitAdmin(new Request('https://example.test/api/admin/messages/all', { headers: { Origin: 'https://example.test', Cookie: cookie } }), adminEnv);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(Array.isArray(data.items) && data.items.length >= 2);
  for (const item of data.items) {
    assert.deepEqual(Object.keys(item).sort(), ['city', 'created_at', 'id', 'name', 'parent_id', 'pending', 'qq', 'text', 'weather']);
  }
  assert.deepEqual(data.items.find((item) => item.id === liveId).pending, false);
  assert.deepEqual(data.items.find((item) => item.id === heldId).pending, true);
  assert.equal(data.items.find((item) => item.id === heldId).text, '待审核留言');

  // Unauthenticated access to /all must be rejected.
  res = await handleGitAdmin(new Request('https://example.test/api/admin/messages/all', { headers: { Origin: 'https://example.test' } }), adminEnv);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'Unauthorized');
});

test('admin can hide a message and its static baseline copy stays hidden', async () => {
  const env = fixture();
  const baseItem = { id: '12345', parent_id: null, text: 'baseline' };
  const { API_DATA } = await import('./src/api-data.generated.js');
  const previous = API_DATA['messages-list-all'];
  API_DATA['messages-list-all'] = { data: { items: [baseItem] } };
  try {
    const visible = await (await handleMessageList(new Request(`${origin}/services/message-list.php`), env)).json();
    assert.equal(visible.data.items.some((item) => String(item.id) === baseItem.id), true);
    const hide = await handleMessageAdmin(new Request('https://example.test/api/admin/messages/hide', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: baseItem.id }),
    }), env, {});
    assert.equal(hide.status, 200);
    const hidden = await (await handleMessageList(new Request(`${origin}/services/message-list.php`), env)).json();
    assert.equal(hidden.data.items.some((item) => String(item.id) === baseItem.id), false);
    assert.equal((await handleMessageAdmin(new Request('https://example.test/api/admin/messages/delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'not-an-id' }),
    }), env, {})).status, 400);
    const dynamic = await submit(env, { text: 'delete me' }, '192.0.2.44');
    const dynamicId = (await dynamic.json()).data.id;
    const deleted = await handleMessageAdmin(new Request('https://example.test/api/admin/messages/delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: dynamicId }),
    }), env, {});
    assert.equal((await deleted.json()).action, 'delete');
    const all = await (await env.MESSAGES.get('public-messages').fetch('https://messages.internal/all')).json();
    assert.equal(all.items.some((item) => item.id === dynamicId), false);
    assert.ok(all.hiddenIds.includes(dynamicId));
    const hideMe = await submit(env, { text: 'hide me' }, '192.0.2.45');
    const hideId = (await hideMe.json()).data.id;
    const hiddenResult = await handleMessageAdmin(new Request('https://example.test/api/admin/messages/hide', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: hideId }),
    }), env, {});
    assert.equal((await hiddenResult.json()).action, 'hide');
    const allAfterHide = await (await env.MESSAGES.get('public-messages').fetch('https://messages.internal/all')).json();
    assert.ok(allAfterHide.hiddenIds.includes(hideId));
    assert.ok(allAfterHide.items.some((item) => item.id === hideId));
    const unhideResult = await handleMessageAdmin(new Request('https://example.test/api/admin/messages/unhide', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: hideId }),
    }), env, {});
    assert.equal((await unhideResult.json()).action, 'unhide');
    const afterUnhide = await (await handleMessageList(new Request(`${origin}/services/message-list.php`), env)).json();
    assert.ok(afterUnhide.data.items.some((item) => item.id === hideId));
    const baselineUnhidden = await handleMessageAdmin(new Request('https://example.test/api/admin/messages/unhide', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: baseItem.id }),
    }), env, {});
    assert.equal((await baselineUnhidden.json()).action, 'unhide');
    const baselineReturns = await (await handleMessageList(new Request(`${origin}/services/message-list.php`), env)).json();
    assert.ok(baselineReturns.data.items.some((item) => String(item.id) === baseItem.id));
  } finally {
    if (previous === undefined) delete API_DATA['messages-list-all']; else API_DATA['messages-list-all'] = previous;
  }
});

test('rejects invalid origins and empty messages; rate limits per visitor', async () => {
  const env = fixture();
  const badOrigin = new Request(`${origin}/services/message.php`, { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'text=x' });
  assert.equal((await handleMessageSubmit(badOrigin, env)).status, 403);
  assert.equal((await submit(env, { text: ' ' })).status, 400);
  for (let i = 0; i < 4; i++) assert.equal((await submit(env, { text: `msg-${i}` }, '198.51.100.1')).status, 200);
  assert.equal((await submit(env, { text: 'too many' }, '198.51.100.1')).status, 429);
});

test('guestbook reply notifies the guest QQ mailbox and the admin recipient', async () => {
  const env = fixture();
  const settings = new Map([['notifySettings', JSON.stringify({ enabled: true, from: '', to: 'me@example.com' })]]);
  env.DB = { prepare() {
    const stmt = {
      bind(...args) { stmt._args = args; return stmt; },
      async first() { return { value: settings.get(String(stmt._args[0])) ?? null }; },
      async all() { return { results: [] }; },
      async run() { settings.set(String(stmt._args[0]), stmt._args[1]); return { success: true }; },
    };
    return stmt;
  } };
  env.RESEND_API_KEY = 're_test';
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options) => {
    sent.push({ url, options });
    return new Response(JSON.stringify({ id: 'email-1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const created = await submit(env, { name: '访客甲', text: '原留言', qq: '12345678' });
    const parentId = (await created.json()).data.id;
    sent.length = 0; // 新留言本身也会发一封通知，这里只统计回复通知。
    const reply = await submit(env, { name: '站主', text: '收到啦' , parent_id: parentId }, '192.0.2.9');
    assert.equal((await reply.json()).Status, true);
    const bodies = sent.map((item) => JSON.parse(item.options.body));
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0].to[0], '12345678@qq.com');
    assert.equal(bodies[1].to[0], 'me@example.com');
    assert.equal(bodies[0].subject, 'LOVE NESTの小窝上有人回复了某人的留言喵~');
    assert.equal(bodies[0].text, '站主 回复说:收到啦\n\n—— 你之前的留言 ——\n访客甲: 原留言');
    assert.equal(bodies[0].from, 'LOVE NEST <support@lonelybing.top>');
  } finally { globalThis.fetch = originalFetch; }
});

test('guestbook reply without QQ only notifies the admin recipient', async () => {
  const env = fixture();
  const settings = new Map([['notifySettings', JSON.stringify({ enabled: true, from: '', to: 'me@example.com' })]]);
  env.DB = { prepare() {
    const stmt = {
      bind(...args) { stmt._args = args; return stmt; },
      async first() { return { value: settings.get(String(stmt._args[0])) ?? null }; },
      async all() { return { results: [] }; },
      async run() { settings.set(String(stmt._args[0]), stmt._args[1]); return { success: true }; },
    };
    return stmt;
  } };
  env.RESEND_API_KEY = 're_test';
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options) => {
    sent.push({ url, options });
    return new Response(JSON.stringify({ id: 'email-2' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const created = await submit(env, { name: '访客乙', text: '匿名留言' });
    const parentId = (await created.json()).data.id;
    sent.length = 0;
    await submit(env, { name: '站主', text: '回复匿名', parent_id: parentId }, '192.0.2.10');
    const bodies = sent.map((item) => JSON.parse(item.options.body));
    assert.equal(bodies.length, 1);
    assert.equal(bodies[0].to[0], 'me@example.com');
  } finally { globalThis.fetch = originalFetch; }
});

test('pending guestbook reply notifies only after approval', async () => {
  const env = fixture();
  const settings = new Map([['notifySettings', JSON.stringify({ enabled: true, from: '', to: 'me@example.com' })]]);
  env.DB = { prepare() {
    const stmt = {
      bind(...args) { stmt._args = args; return stmt; },
      async first() { return { value: settings.get(String(stmt._args[0])) ?? null }; },
      async all() { return { results: [] }; },
      async run() { settings.set(String(stmt._args[0]), stmt._args[1]); return { success: true }; },
    };
    return stmt;
  } };
  env.RESEND_API_KEY = 're_test';
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options) => {
    sent.push({ url, options });
    return new Response(JSON.stringify({ id: 'email-3' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const created = await submit(env, { name: '访客丙', text: '需要审核的留言', qq: '87654321' });
    const parentId = (await created.json()).data.id;
    sent.length = 0;
    await handleMessageAdmin(new Request('https://example.com/api/admin/messages/config', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }),
    }), env);
    const reply = await submit(env, { name: '站主', text: '待审核回复', parent_id: parentId }, '192.0.2.11');
    const replyPayload = await reply.json();
    assert.equal(replyPayload.data.pending, true);
    assert.equal(sent.length, 0);
    const pending = await (await handleMessageAdmin(new Request('https://example.com/api/admin/messages/pending'), env)).json();
    assert.equal(pending.items.length, 1);
    const review = await handleMessageAdmin(new Request('https://example.com/api/admin/messages/review', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: replyPayload.data.id, action: 'approve' }),
    }), env);
    assert.equal(review.status, 200);
    const bodies = sent.map((item) => JSON.parse(item.options.body));
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0].to[0], '87654321@qq.com');
    assert.equal(bodies[1].to[0], 'me@example.com');
  } finally { globalThis.fetch = originalFetch; }
});

test('pending new guestbook message notifies only after approval', async () => {
  const env = fixture();
  const settings = new Map([['notifySettings', JSON.stringify({ enabled: true, from: '', to: 'me@example.com' })]]);
  env.DB = { prepare() {
    const stmt = {
      bind(...args) { stmt._args = args; return stmt; },
      async first() { return { value: settings.get(String(stmt._args[0])) ?? null }; },
      async all() { return { results: [] }; },
      async run() { settings.set(String(stmt._args[0]), stmt._args[1]); return { success: true }; },
    };
    return stmt;
  } };
  env.RESEND_API_KEY = 're_test';
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options) => {
    sent.push({ url, options });
    return new Response(JSON.stringify({ id: 'email-pending-new' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    await handleMessageAdmin(new Request('https://example.com/api/admin/messages/config', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }),
    }), env);
    const created = await submit(env, { name: '待审核访客', text: '第一条待审核留言' });
    const payload = await created.json();
    assert.equal(payload.data.pending, true);
    assert.equal(sent.length, 0, '待审核阶段不应发送通知');
    const review = await handleMessageAdmin(new Request('https://example.com/api/admin/messages/review', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: payload.data.id, action: 'approve' }),
    }), env);
    assert.equal(review.status, 200);
    const bodies = sent.map((item) => JSON.parse(item.options.body));
    assert.equal(bodies.length, 1, '审核通过后应发送一条新留言通知');
    assert.equal(bodies[0].to[0], 'me@example.com');
    assert.equal(bodies[0].subject, 'LOVE NESTの小窝上有新留言了喵~');
    assert.match(bodies[0].text, /待审核访客留言说:第一条待审核留言/);
  } finally { globalThis.fetch = originalFetch; }
});

test('multiple admin recipients receive the reply notification', async () => {
  const env = fixture();
  const settings = new Map([['notifySettings', JSON.stringify({ enabled: true, from: '', to: 'me@example.com, other@example.com' })]]);
  env.DB = { prepare() {
    const stmt = {
      bind(...args) { stmt._args = args; return stmt; },
      async first() { return { value: settings.get(String(stmt._args[0])) ?? null }; },
      async all() { return { results: [] }; },
      async run() { settings.set(String(stmt._args[0]), stmt._args[1]); return { success: true }; },
    };
    return stmt;
  } };
  env.RESEND_API_KEY = 're_test';
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options) => {
    sent.push({ url, options });
    return new Response(JSON.stringify({ id: 'email-4' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const created = await submit(env, { name: '访客丁', text: '多收件人测试' });
    const parentId = (await created.json()).data.id;
    sent.length = 0;
    await submit(env, { name: '站主', text: '回复' , parent_id: parentId }, '192.0.2.12');
    const bodies = sent.map((item) => JSON.parse(item.options.body));
    assert.equal(bodies.length, 1);
    assert.deepEqual(bodies[0].to, ['me@example.com', 'other@example.com']);
  } finally { globalThis.fetch = originalFetch; }
});
