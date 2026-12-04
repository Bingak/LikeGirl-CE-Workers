import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engagement, handleEngagement, handleMessageInteraction, shanghaiDate } from './engagement.js';
import { API_DATA } from './src/api-data.generated.js';
import { SECTION_KEYS } from './content-store.js';
import { handleCommentAdmin } from './engagement-admin.js';
import { handleNotifyAdmin, notifyNewComment } from './notify.js';

const url = 'https://example.com/api/engagement';

// 评论设置现在只从 D1 的 env.DB 读取；把快照拆成 15 行喂给 D1 mock。
function d1ContentEnv(overrides = {}) {
  const source = { ...API_DATA['site-content'], ...overrides };
  const rows = SECTION_KEYS.map((section) => ({ section, value: JSON.stringify(source[section] ?? null) }));
  return { DB: {
    prepare() {
      return {
        bind() { return this; },
        async all() { return { results: rows }; },
        async run() { return { success: true }; },
      };
    },
  } };
}
function fixture() {
  const objects = new Map();
  return {ENGAGEMENT: {idFromName: (name) => name, get(name) {
    if (!objects.has(name)) {
      const db = new DatabaseSync(':memory:');
      objects.set(name, new Engagement({storage:{
        transactionSync(fn) { return fn(); },
        sql:{exec(query, ...values) {
          if (!values.length) return db.exec(query);
          const stmt = db.prepare(query);
          return /^SELECT/i.test(query) ? {toArray: () => stmt.all(...values)} : {rowsWritten:stmt.run(...values).changes};
        }},
      }}));
    }
    return {fetch(path, options) { return objects.get(name).fetch(new Request(path, options)); }};
  }}};
}
const post = (body, cookie = '', origin = 'https://example.com') => new Request(url, {method:'POST', headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie}, body:JSON.stringify(body)});
const albums = [{code:'a'}, {code:'b'}];
const messageUrl = 'https://example.com/services/interaction.php';
const visitorCookie = (id) => `lg_visit=${id}`;
const likeVisitorCookie = (id) => `lg_message_likes=${id}`;
function formPost(body, cookie = '', origin = 'https://example.com', contentType = 'application/x-www-form-urlencoded') {
  const headers = {Origin:origin,'Content-Type':contentType};
  if (cookie) headers.Cookie = cookie;
  return new Request(messageUrl, {method:'POST',headers,body:new URLSearchParams(body).toString()});
}
const messages = [{id:'101'}, {id:'202'}];

test('counts PV independently of UV, which is deduplicated by browser', async () => {
  const env = fixture();
  const request = {kind:'site-view'};
  const first = await handleEngagement(post(request), env);
  const cookie = first.headers.get('Set-Cookie').split(';')[0];
  assert.deepEqual(await first.json(), {todayPv:1,todayUv:1,totalPv:1,totalUv:1});
  assert.deepEqual(await (await handleEngagement(post(request, cookie), env)).json(), {todayPv:2,todayUv:1,totalPv:2,totalUv:1});
  assert.deepEqual(await (await handleEngagement(post(request), env)).json(), {todayPv:3,todayUv:2,totalPv:3,totalUv:2});
});

test('albums are isolated and applying the same like state twice is idempotent', async () => {
  const env = fixture();
  const view = await handleEngagement(post({kind:'album-view',album:'a'}), env, albums);
  const cookie = view.headers.get('Set-Cookie').split(';')[0];
  assert.deepEqual(await view.json(), {views:1,likes:0,liked:false,uniqueViewers:1});
  for (const liked of [true,true,false,false]) {
    assert.deepEqual(await (await handleEngagement(post({kind:'album-like',album:'a',liked}, cookie), env, albums)).json(), {views:1,likes:Number(liked),liked,uniqueViewers:1});
  }
  assert.deepEqual(await (await handleEngagement(new Request(`${url}?album=b`, {headers:{Cookie:cookie}}), env, albums)).json(), {views:0,likes:0,liked:false,uniqueViewers:0});
  assert.equal((await handleEngagement(post({kind:'album-view',album:'missing'}, cookie), env, albums)).status, 404);
  assert.equal((await handleEngagement(post({kind:'album-view',album:'b'}, cookie, 'https://elsewhere.test'), env, albums)).status, 403);
});

test('albums still work when the content snapshot has no album records', async () => {
  const env = fixture();
  const view = await handleEngagement(post({kind:'album-view',album:'album-without-snapshot'}), env, []);
  assert.equal(view.status, 200);
  assert.deepEqual(await view.json(), {views:1,likes:0,liked:false,uniqueViewers:1});
  const like = await handleEngagement(post({kind:'album-like',album:'album-without-snapshot',liked:true}), env, []);
  assert.equal(like.status, 200);
  assert.deepEqual(await like.json(), {views:1,likes:1,liked:true,uniqueViewers:1});
});

test('legacy message likes persist, toggle idempotently, and isolate visitors and other engagement kinds', async () => {
  const env = fixture();
  const visitor = 'a'.repeat(32), other = 'b'.repeat(32), cookie = visitorCookie(visitor);
  const status = () => new Request(`${messageUrl}?action=status&items=message%3A101`, {headers:{Cookie:cookie}});
  const initialStatus = await handleMessageInteraction(status(), env, messages);
  assert.deepEqual((await initialStatus.json()).data.items[0], {target_type:'message',target_id:'101',liked:false,like_count:0,view_count:0});
  const likeId = initialStatus.headers.get('Set-Cookie').match(/lg_message_likes=([a-f0-9]{32})/)[1];
  const cookieWithLikeId = `${cookie}; ${likeVisitorCookie(likeId)}`;
  const like = () => formPost({action:'like',target_type:'message',target_id:'101'}, cookieWithLikeId);
  assert.deepEqual((await (await handleMessageInteraction(like(), env, messages)).json()).data, {liked:true,like_count:1});
  assert.deepEqual((await (await handleMessageInteraction(like(), env, messages)).json()).data, {liked:false,like_count:0});
  const setLiked = (liked) => formPost({action:'like',target_type:'message',target_id:'101',liked:String(liked)}, cookieWithLikeId);
  assert.deepEqual((await (await handleMessageInteraction(setLiked(true), env, messages)).json()).data, {liked:true,like_count:1});
  assert.deepEqual((await (await handleMessageInteraction(setLiked(true), env, messages)).json()).data, {liked:true,like_count:1});
  assert.deepEqual((await (await handleMessageInteraction(setLiked(false), env, messages)).json()).data, {liked:false,like_count:0});
  assert.deepEqual((await (await handleMessageInteraction(setLiked(true), env, messages)).json()).data, {liked:true,like_count:1});
  assert.deepEqual((await (await handleMessageInteraction(formPost({action:'like',target_type:'message',target_id:'101'}, `${visitorCookie(other)}; ${likeVisitorCookie(other)}`), env, messages)).json()).data, {liked:true,like_count:2});
  const statusWithLikeCookie = () => new Request(`${messageUrl}?action=status&items=message%3A101`, {headers:{Cookie:cookieWithLikeId}});
  assert.equal((await (await handleMessageInteraction(statusWithLikeCookie(), env, messages)).json()).data.items[0].liked, true);
  const genericStatus = new Request(`${url}?target_type=message&target_id=101&action=status`, {headers:{Cookie:cookieWithLikeId}});
  assert.deepEqual(await (await handleEngagement(genericStatus, env)).json(), {liked:true,like_count:2,view_count:0,changed:false});
  const otherStatus = new Request(`${messageUrl}?action=status&items=message%3A101`, {headers:{Cookie:`${visitorCookie(other)}; ${likeVisitorCookie(other)}`}});
  assert.equal((await (await handleMessageInteraction(otherStatus, env, messages)).json()).data.items[0].liked, true);
  assert.deepEqual(await (await handleEngagement(post({kind:'album-like',album:'a',liked:true}, cookie), env, albums)).json(), {views:0,likes:1,liked:true,uniqueViewers:0});
});

test('legacy interaction validates origin, form body, and message existence', async () => {
  const env = fixture();
  const cookie = visitorCookie('a'.repeat(32));
  assert.equal((await handleMessageInteraction(formPost({action:'like',target_type:'message',target_id:'101'},cookie,'https://evil.test'),env,messages)).status,403);
  assert.equal((await handleMessageInteraction(formPost({action:'like',target_type:'message',target_id:'101'},cookie,'https://example.com','text/plain'),env,messages)).status,415);
  assert.equal((await handleMessageInteraction(formPost({action:'wat',target_type:'message',target_id:'101'},cookie),env,messages)).status,400);
  assert.equal((await handleMessageInteraction(formPost({action:'like',target_type:'message',target_id:'999'},cookie),env,messages)).status,404);
  assert.equal((await handleMessageInteraction(formPost({action:'like',target_type:'message',target_id:'bad!'},cookie),env,messages)).status,400);
});

test('G2 target likes are unique per target and visitor across supported target types', async () => {
  const env = fixture();
  const visitor = 'c'.repeat(32);
  const status = () => new Request(`${url}?target_type=article&target_id=42&action=status`, {headers:{Cookie:visitorCookie(visitor)}});
  assert.deepEqual(await (await handleEngagement(status(), env)).json(), {liked:false,like_count:0,view_count:0,changed:false});
  const like = () => post({target_type:'article',target_id:'42',action:'like'}, visitorCookie(visitor));
  assert.deepEqual(await (await handleEngagement(like(), env)).json(), {liked:true,like_count:1,view_count:0,changed:true});
  assert.deepEqual(await (await handleEngagement(like(), env)).json(), {liked:true,like_count:1,view_count:0,changed:false});
  const secondVisitor = 'd'.repeat(32);
  assert.deepEqual(await (await handleEngagement(post({target_type:'article',target_id:'42',action:'like'}, visitorCookie(secondVisitor)), env)).json(), {liked:true,like_count:2,view_count:0,changed:true});
  assert.deepEqual(await (await handleEngagement(post({target_type:'moment',target_id:'42',action:'like'}, visitorCookie(visitor)), env)).json(), {liked:true,like_count:1,view_count:0,changed:true});
  assert.deepEqual(await (await handleEngagement(post({target_type:'article',target_id:'42',action:'unlike'}, visitorCookie(visitor)), env)).json(), {liked:false,like_count:1,view_count:0,changed:true});
  assert.deepEqual(await (await handleEngagement(post({target_type:'article',target_id:'42',action:'unlike'}, visitorCookie(secondVisitor)), env)).json(), {liked:false,like_count:0,view_count:0,changed:true});
  assert.equal((await handleEngagement(post({target_type:'unknown',target_id:'42',action:'like'}, visitorCookie(visitor)), env)).status,400);
});

test('G2 comments are bounded, rate-limited per visitor, moderated, and publicly listed only when approved', async () => {
  const env = { ...fixture(), ...d1ContentEnv({commentSettings:{enableComments:true,requireModeration:true}}) };
  const visitor = 'e'.repeat(32), cookie = visitorCookie(visitor);
  const submit = (body, visitorCookie = cookie) => post({target_type:'article',target_id:'42',action:'comment',...body},visitorCookie);
  const pending = await handleEngagement(submit({text:'  first comment  ',name:'A'}),env);
  assert.equal(pending.status,200);
  assert.equal((await pending.json()).comment.status,'pending');
  assert.equal((await handleEngagement(submit({text:'too soon'}),env)).status,429);
  const list = () => new Request(`${url}?target_type=article&target_id=42&action=comments`,{headers:{Cookie:cookie}});
  assert.deepEqual(await (await handleEngagement(list(),env)).json(),{comments:[]});
  assert.equal((await handleEngagement(submit({text:'x'.repeat(501)}),env)).status,400);
  assert.equal((await handleEngagement(submit({text:'   '}),env)).status,400);
  const disabled = { ...fixture(), ...d1ContentEnv({commentSettings:{enableComments:false}}) };
  assert.equal((await handleEngagement(submit({text:'blocked'}),disabled)).status,403);
});

test('G2 comments auto-approve when moderation is disabled and honor Unicode length bounds', async () => {
  const env = { ...fixture(), ...d1ContentEnv({commentSettings:{enableComments:true,requireModeration:false}}) };
  const cookie = visitorCookie('f'.repeat(32));
  const created = await handleEngagement(post({target_type:'moment',target_id:'m1',action:'comment',name:'',text:'界'.repeat(500)},cookie),env);
  assert.equal(created.status,200);
  assert.equal((await created.json()).comment.status,'approved');
  const listed = await handleEngagement(new Request(`${url}?target_type=moment&target_id=m1&action=comments&limit=1`),env);
  const data = await listed.json();
  assert.equal(data.comments.length,1);
  assert.equal(data.comments[0].text.length,500);
  assert.equal((await handleEngagement(post({target_type:'moment',target_id:'m1',action:'comment',text:'x'.repeat(501)} ,cookie),env)).status,400);
});

test('待审核评论可通过管理接口列出并审核，通过后公开可见', async () => {
  const env = { ...fixture(), ...d1ContentEnv({commentSettings:{enableComments:true,requireModeration:true}}) };
  const submit = (visitor, text) => handleEngagement(post({target_type:'article',target_id:'42',action:'comment',text,name:'审核测试'}, visitorCookie(visitor)), env);
  assert.equal((await submit('a'.repeat(32), '第一条待审核')).status, 200);
  assert.equal((await submit('b'.repeat(32), '第二条待审核')).status, 200);
  const pendingRes = await handleCommentAdmin(new Request('https://example.com/api/admin/comments/pending'), env);
  assert.equal(pendingRes.status, 200);
  const pending = await pendingRes.json();
  assert.equal(pending.items.length, 2);
  // DO 按 created_at DESC 排序，明确按文本选择要批准的那条，避免依赖返回顺序。
  const approved = pending.items.find((item) => item.text === '第二条待审核');
  assert.ok(approved, 'the second pending comment is listed');
  const reviewRes = await handleCommentAdmin(new Request('https://example.com/api/admin/comments/review', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id:approved.id, action:'approve'}),
  }), env);
  assert.equal(reviewRes.status, 200);
  const after = await handleCommentAdmin(new Request('https://example.com/api/admin/comments/pending'), env);
  const remaining = (await after.json()).items;
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].text, '第一条待审核');
  const listed = await handleEngagement(new Request(`${url}?target_type=article&target_id=42&action=comments`,{headers:{Cookie:visitorCookie('c'.repeat(32))}}), env);
  assert.deepEqual((await listed.json()).comments.map((c) => c.text), ['第二条待审核']);
});

test('通知设置读写与 Resend 发送请求', async () => {
  const env = fixture();
  const settings = new Map();
  // 通知设置现在写入 D1 的 settings 表（键 notifySettings），通过 .first() 读回。
  env.DB = { prepare(sql) {
    const stmt = {
      bind(...args) { stmt._args = args; return stmt; },
      async first() { return { value: settings.get(String(stmt._args[0])) ?? null }; },
      async all() { return { results: [] }; },
      async run() { settings.set(String(stmt._args[0]), stmt._args[1]); return { success: true }; },
    };
    return stmt;
  } };
  const putRes = await handleNotifyAdmin(new Request('https://example.com/api/admin/notify', {
    method:'PUT', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({enabled:true, from:'LikeGirl <onboarding@resend.dev>', to:'me@example.com'}),
  }), env);
  assert.equal(putRes.status, 200);
  const cfg = await handleNotifyAdmin(new Request('https://example.com/api/admin/notify'), env);
  assert.equal((await cfg.json()).enabled, true);
  env.RESEND_API_KEY = 're_test';
  const sent = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    sent.push({url, options});
    return new Response(JSON.stringify({id:'email-1'}), {status:200, headers:{'Content-Type':'application/json'}});
  };
  try {
    const result = await notifyNewComment(env, {targetType:'article',targetId:'abc',name:'访客',text:'你好',status:'approved'});
    assert.equal(result.ok, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'https://api.resend.com/emails');
    assert.equal(JSON.parse(sent[0].options.body).to[0], 'me@example.com');
    assert.equal(JSON.parse(sent[0].options.body).subject, 'LOVE NESTの小窝上有新留言了喵~');
    assert.equal(JSON.parse(sent[0].options.body).text, '访客留言说:你好');
    assert.equal(sent[0].options.headers['Authorization'], 'Bearer re_test');
  } finally { globalThis.fetch = originalFetch; }
});

test('daily boundary is midnight in Shanghai', () => {
  assert.equal(shanghaiDate(Date.parse('2026-11-30T15:59:59Z')), '2026-11-30');
  assert.equal(shanghaiDate(Date.parse('2026-11-30T16:00:00Z')), '2026-12-01');
});
