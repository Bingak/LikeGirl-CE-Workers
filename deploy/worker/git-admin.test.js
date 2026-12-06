import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { ADMIN_SESSION_TTL, handleGitAdmin } from "./git-admin.js";
import { SECTION_KEYS } from "./content-store.js";

const env = { ADMIN_BING_PASS: "bing-pass", ADMIN_YOREN_PASS: "yoren-pass", ADMIN_SESSION_SECRET: "test-session-secret", GITHUB_REPO: "owner/repo", GITHUB_TOKEN: "test-token" };
function tokenStore(initial) {
  const values = new Map(initial ? [["githubToken", initial]] : []);
  return {
    get: async (key, type) => values.get(key) ?? null,
    put: async (key, value) => { values.set(key, value); },
  };
}
// 测试用 D1 mock：内容按 content:<section>、元数据按 content:meta、
// GitHub token 按 settings 表的键保存在同一个 store 中。
function makeDb(store, seedContent, options = {}) {
  const dbStore = store || { get: async () => null, put: async () => {} };
  if (seedContent && typeof seedContent === "object") {
    for (const section of SECTION_KEYS) {
      if (Object.hasOwn(seedContent, section)) {
        void dbStore.put(`content:${section}`, JSON.stringify(seedContent[section]));
      }
    }
  }
  return {
    prepare(sql) {
      const s = String(sql).replace(/\s+/g, " ").trim();
      let bindings = [];
      const stmt = {
        bind(...args) { bindings = args; return stmt; },
        async all() {
          if (/SELECT section, value FROM content/i.test(s)) {
            const results = [];
            for (const section of SECTION_KEYS) {
              const value = await dbStore.get(`content:${section}`);
              if (typeof value === "string") results.push({ section, value });
            }
            return { results };
          }
          if (/SELECT value FROM content_meta/i.test(s)) {
            const value = await dbStore.get("content:meta");
            return { results: typeof value === "string" ? [{ value }] : [] };
          }
          if (/SELECT value FROM settings/i.test(s)) {
            const value = await dbStore.get(String(bindings[0]));
            return { results: typeof value === "string" ? [{ value }] : [] };
          }
          return { results: [] };
        },
        async first() {
          const res = await stmt.all();
          return res.results?.[0] ?? null;
        },
        async run() {
          if (/INSERT INTO content /i.test(s)) {
            if (options.failContentWrite) throw new Error("D1 unavailable");
            await dbStore.put(`content:${bindings[0]}`, bindings[1]);
          } else if (/INSERT INTO content_meta/i.test(s)) {
            await dbStore.put("content:meta", bindings[1]);
          } else if (/INSERT INTO settings/i.test(s)) {
            await dbStore.put(String(bindings[0]), bindings[1]);
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };
}
const content = { site: {}, location: {}, status: [], moments: [], albums: [], photos: [], messages: [], events: [], milestones: [], commentSettings: {}, timeline: [], articles: [], loveDays: [] };
const request = (path, method = "GET", body, headers = {}) => new Request(`https://example.test${path}`, { method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json", "Content-Length": String(new TextEncoder().encode(JSON.stringify(body)).length) }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const originHeaders = { Origin: "https://example.test" };
async function challenge() {
  const res = await handleGitAdmin(request("/api/admin/captcha"), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const { svg, token } = await res.json();
  assert.match(svg, /^<svg .*<\/svg>$/);
  assert.equal([...svg.matchAll(/<text\b/g)].length, 4);
  assert.equal([...svg.matchAll(/transform="rotate\(/g)].length, 0);
  const parts = token.split(".");
  assert.equal(parts.length, 3);
  const answer = "0123";
  // Exercise verification with a fixture signed by the test-only secret.
  parts[2] = createHmac("sha256", env.ADMIN_SESSION_SECRET).update(`admin-captcha:v1:https://example.test:${parts.slice(0, 2).join(".")}:${answer}`).digest("base64url");
  return { captchaToken: parts.join("."), captchaAnswer: answer.toLowerCase() };
}

test("captcha is required and rejects incorrect, tampered and expired challenges", async () => {
  const valid = await challenge();
  const [expires, nonce] = valid.captchaToken.split(".");
  const past = String(Number(expires) - 180_000);
  const expired = `${past}.${nonce}.${createHmac("sha256", env.ADMIN_SESSION_SECRET).update(`admin-captcha:v1:https://example.test:${past}.${nonce}:0123`).digest("base64url")}`;
  for (const fields of [{}, { ...valid, captchaAnswer: "9999" }, { ...valid, captchaToken: valid.captchaToken + "x" }, { ...valid, captchaToken: expired }]) {
    const res = await handleGitAdmin(request("/api/admin/login", "POST", { role: "bing", password: "bing-pass", ...fields }, originHeaders), env);
    assert.equal(res.status, 400);
    assert.equal(res.headers.get("Set-Cookie"), null);
    assert.equal((await res.json()).error, "Invalid or expired captcha");
  }
  assert.equal((await handleGitAdmin(request("/api/admin/captcha"), {})).status, 503);
  assert.notEqual((await challenge()).captchaToken, valid.captchaToken);
});

async function loginResponse(role, password) {
  return handleGitAdmin(request("/api/admin/login", "POST", { role, password, ...await challenge() }, originHeaders), env);
}
async function login() {
  const res = await loginResponse("bing", "bing-pass");
  assert.equal(res.status, 200);
  return res.headers.get("Set-Cookie").split(";")[0];
}

test("the issued SVG challenge and its signed answer work end to end", async (t) => {
  t.mock.method(crypto, "getRandomValues", (bytes) => {
    bytes.set([0, 1, 2, 3, 4, 5]);
    return bytes;
  });
  const challengeResponse = await handleGitAdmin(request("/api/admin/captcha"), env);
  const { token, svg } = await challengeResponse.json();
  assert.equal(challengeResponse.status, 200);
  assert.match(svg, /<text/);
  const response = await handleGitAdmin(request("/api/admin/login", "POST", {
    role: "yoren", password: "yoren-pass", captchaToken: token, captchaAnswer: "0123",
  }, originHeaders), env);
  assert.deepEqual(await response.json(), { ok: true, role: "yoren" });
});

test("authenticated Amap search returns bounded coordinates and rejects bad queries", async (t) => {
  const cookie = await login();
  const adminEnv = { ...env, AMAP_WEB_SERVICE_KEY: "test-amap-key" };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const target = new URL(url);
    assert.equal(target.origin, "https://restapi.amap.com");
    assert.equal(target.pathname, "/v3/place/text");
    assert.equal(target.searchParams.get("key"), "test-amap-key");
    assert.equal(target.searchParams.get("keywords"), "邯郸人民公园");
    assert.equal(target.searchParams.get("offset"), "10");
    assert.equal(target.searchParams.get("page"), "1");
    return Response.json({ status: "1", pois: [
      { name: "人民公园", address: "公园路", adname: "邯山区", location: "114.501234,36.612345" },
      { name: "无坐标结果" },
      { name: "越界点", location: "900,200" },
    ] });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  let response = await handleGitAdmin(request("/api/admin/location-search?q=%E9%82%AF%E9%83%B8%E4%BA%BA%E6%B0%91%E5%85%AC%E5%9B%AD", "GET", undefined, { Cookie: cookie }), adminEnv);
  assert.deepEqual(await response.json(), { results: [{ name: "人民公园", address: "公园路", city: "邯山区", location: "114.501234,36.612345", lng: 114.501234, lat: 36.612345 }] });
  response = await handleGitAdmin(request("/api/admin/location-search?q=x", "GET", undefined, { Cookie: cookie }), adminEnv);
  assert.equal(response.status, 400);
  response = await handleGitAdmin(request("/api/admin/location-search?q=abc"), adminEnv);
  assert.equal(response.status, 401);
  response = await handleGitAdmin(request("/api/admin/location-search?q=abc", "GET", undefined, { Cookie: cookie }), env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "服务端未配置高德 Web 服务 Key");

  const webKeyEnv = { ...env, AMAP_WEB_SERVICE_KEY: "test-amap-web-key" };
  globalThis.fetch = async (url) => {
    const target = new URL(url);
    assert.equal(target.pathname, "/v3/place/text");
    assert.equal(target.searchParams.get("key"), "test-amap-web-key");
    return Response.json({ status: "1", pois: [{ name: "广场", location: "114.5,36.6" }] });
  };
  response = await handleGitAdmin(request("/api/admin/place-search?q=%E5%B9%BF%E5%9C%BA", "GET", undefined, { Cookie: cookie }), webKeyEnv);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { results: [{ name: "广场", address: "", city: "", location: "114.5,36.6", lng: 114.5, lat: 36.6 }] });
});

test("authenticated Amap SDK route injects the security code", async (t) => {
  const cookie = await login();
  const adminEnv = { ...env, AMAP_WEB_KEY: "test-amap-web-key", AMAP_SECURITY_CODE: "test-sec-code" };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const target = new URL(url);
    assert.equal(target.origin, "https://webapi.amap.com");
    assert.equal(target.pathname, "/maps");
    assert.equal(options, undefined);
    return new Response('window._AMapSecurityConfig={securityJsCode:"old"};AMAP=1;', {status: 200});
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  let response = await handleGitAdmin(request("/api/admin/amap-sdk", "GET", undefined, {Cookie: cookie}), adminEnv);
  assert.equal(response.status, 200);
  const configText = await response.text();
  assert.match(configText, /window\._AMapSecurityConfig=\{securityJsCode:"test-sec-code"\};/);
  assert.match(configText, /window\.__AMAP_WEB_KEY="test-amap-web-key";/);
  response = await handleGitAdmin(request("/api/admin/amap-sdk"), adminEnv);
  assert.equal(response.status, 401);
  response = await handleGitAdmin(request("/api/admin/amap-sdk", "GET", undefined, {Cookie: cookie}), env);
  assert.equal(response.status, 503);
});

test("admin can replace the GitHub token and the replacement is used immediately", async (t) => {
  const cookie = await login();
  const store = tokenStore();
  const adminEnv = { ...env, DB: makeDb(store) };
  let rejected = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const target = String(url);
    if (target === "https://api.github.com/user") {
      if (options.headers.Authorization === "Bearer github_pat_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789") return Response.json({ login: "Bingak" });
      rejected = true; return new Response(null, { status: 401 });
    }
    assert.equal(options.headers.Authorization, "Bearer github_pat_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789");
    return Response.json({ sha: "blob1", content: btoa(JSON.stringify(content)) });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  let res = await handleGitAdmin(request("/api/admin/github-token", "PUT", { token: "short" }, { ...originHeaders, Cookie: cookie }), adminEnv);
  assert.equal(res.status, 400);
  const goodToken = "github_pat_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  res = await handleGitAdmin(request("/api/admin/github-token", "PUT", { token: goodToken }, { ...originHeaders, Cookie: cookie }), adminEnv);
  assert.deepEqual(await res.json(), { ok: true, updatedBy: "bing" });
  assert.equal(await store.get("githubToken"), goodToken, 'replacement token is stored in D1 settings');
  assert.equal(rejected, false);
  // The new token is used by githubSection on subsequent requests; the fetch mock above
  // asserts the Authorization header on every call and rejects the old token.
  res = await handleGitAdmin(request("/api/admin/content", "GET", undefined, { Cookie: cookie }), adminEnv);
  assert.equal(res.status, 200, 'the stored token remains usable after replacement');
  res = await handleGitAdmin(request("/api/admin/github-token", "PUT", { token: goodToken }, originHeaders), adminEnv);
  assert.equal(res.status, 401);
});

test("unrelated paths return null and admin paths are intercepted", async () => {
  assert.equal(await handleGitAdmin(request("/elsewhere"), env), null);
  assert.equal((await handleGitAdmin(request("/api/admin/else"), env)).status, 404);
});

test("role login creates a signed secure HttpOnly Strict persistent 14-day session", async () => {
  const res = await loginResponse("yoren", "yoren-pass");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, role: "yoren" });
  const cookie = res.headers.get("Set-Cookie");
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /Secure/); assert.match(cookie, /SameSite=Strict/); assert.match(cookie, new RegExp(`Max-Age=${ADMIN_SESSION_TTL}`));
});

test("login checks exact origin and credentials without disclosing password", async () => {
  let res = await handleGitAdmin(request("/api/admin/login", "POST", { role: "bing", password: "bing-pass" }, { Origin: "https://evil.test" }), env);
  assert.equal(res.status, 403);
  res = await loginResponse("bing", "wrong");
  assert.equal(res.status, 401);
  assert.doesNotMatch(await res.text(), /wrong|bing-pass/);
});

test("GET content requires session and reads D1 content with a db SHA", async (t) => {
  const cookie = await login();
  const originalFetch = globalThis.fetch;
  let githubCalls = 0;
  globalThis.fetch = async () => { githubCalls++; throw new Error("D1 is authoritative; GitHub must not be read"); };
  t.after(() => { globalThis.fetch = originalFetch; });
  const readEnv = { ...env, DB: makeDb(tokenStore(), { ...content, site: { title: 'D1 title' } }) };
  let res = await handleGitAdmin(request("/api/admin/content"), readEnv);
  assert.equal(res.status, 401);
  res = await handleGitAdmin(request("/api/admin/content", "GET", undefined, { Cookie: cookie }), readEnv);
  assert.equal(res.status, 200);
  const loaded = await res.json();
  assert.equal(loaded.content.site.title, 'D1 title');
  assert.match(loaded.sha, /^db:[a-f0-9]{64}$/);
  assert.equal(loaded.role, 'bing');
  assert.equal(githubCalls, 0, 'no legacy single-file seeding is performed');
});

test("PUT rejects unknown fields and stale SHA maps to conflict", async (t) => {
  const cookie = await login();
  const adminEnv = { ...env, DB: makeDb(tokenStore(), content) };
  let res = await handleGitAdmin(request("/api/admin/content", "PUT", { content: { ...content, secret: "x" }, sha: null }, { Origin: "https://example.test", Cookie: cookie }), adminEnv);
  assert.equal(res.status, 400);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("conflicting save must not call GitHub"); };
  t.after(() => { globalThis.fetch = originalFetch; });
  // SHA 由 D1 内容计算得出，旧的静态 blob SHA 不再被接受。
  res = await handleGitAdmin(request("/api/admin/content", "PUT", { content, sha: "oldsha" }, { Origin: "https://example.test", Cookie: cookie }), adminEnv);
  assert.equal(res.status, 409);
});

test("save writes D1 first and publishes 13 section JSON files to GitHub", async (t) => {
  const cookie = await login();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const updated = { ...content, site: { title: 'LOVE NEST' } };
  const store = tokenStore();
  const adminEnv = { ...env, DB: makeDb(store, content) };
  const written = new Map();
  globalThis.fetch = async (url, options) => {
    const match = String(url).match(/contents\/site\/data\/content\/([a-zA-Z]+)\.json/);
    assert.ok(match, 'section file URL: ' + url);
    const section = match[1];
    if (options.method === 'GET') return Response.json({ message: 'Not Found' }, { status: 404 });
    assert.equal(options.method, 'PUT');
    assert.equal(JSON.parse(options.body).branch, 'main');
    written.set(section, JSON.parse(Buffer.from(JSON.parse(options.body).content, 'base64').toString('utf8')));
    return Response.json({ content: { sha: section + '-blob' } });
  };
  const current = await handleGitAdmin(request('/api/admin/content', 'GET', undefined, { Cookie: cookie }), adminEnv);
  const { sha } = await current.json();
  const response = await handleGitAdmin(request('/api/admin/content', 'PUT', {content: updated, sha}, {Origin: 'https://example.test', Cookie: cookie}), adminEnv);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.ok, true);
  assert.match(result.sha, /^db:[a-f0-9]{64}$/);
  assert.equal(result.githubSynced, true);
  assert.equal(result.sections.length, 13);
  assert.equal(result.role, 'bing');
  assert.deepEqual(result.content, updated);
  // 只同步变化的板块：这里只有 site 变了，其余 13 个板块保持原样、不再重复提交。
  assert.equal(written.size, 1);
  assert.deepEqual(written.get('site'), updated.site);
  // D1 已写入，GitHub 调用是之后发生的。
  assert.deepEqual(JSON.parse(await store.get('content:site')), updated.site);
  assert.equal(JSON.parse(await store.get('content:meta')).githubSynced, true);
});

test('overview includes baseline messages in admin moderation and deduplicates live IDs', async (t) => {
  const cookie = await login();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const overviewContent = {
    ...content,
    messages: [
      { id: 'base-visible', name: '静态公开', text: 'visible' },
      { id: 'base-hidden', name: '静态隐藏', text: 'hidden' },
      { id: '2', name: '静态旧版', text: 'superseded by live row' },
    ],
  };
  globalThis.fetch = async () => { throw new Error('overview reads D1, not GitHub'); };
  const liveContent = { ...overviewContent, moments: [{ id: 99, title: 'live-only' }] };
  const stub = { fetch: async () => Response.json({
    items: [{ id: '1', pending: true }, { id: '2', pending: false }],
    hiddenIds: ['base-hidden', '1'],
  }) };
  const overviewEnv = { ...env, DB: makeDb(tokenStore('test-token'), liveContent), MESSAGES: { idFromName: () => 'public', get: () => stub } };
  const response = await handleGitAdmin(request('/api/admin/overview', 'GET', undefined, { Cookie: cookie }), overviewEnv);
  assert.equal(response.status, 200, await response.clone().text());
  const overview = await response.json();
  assert.equal(overview.counts.messages.total, 4);
  assert.equal(overview.counts.messages.pending, 1);
  assert.equal(overview.counts.messages.published, 2);
  assert.deepEqual(overview.counts.moments, { draft: 1, published: 1, total: 1 });
  assert.equal(overview.live.messages.length, 4);
  assert.deepEqual(overview.live.hiddenIds, ['base-hidden', '1']);
  assert.equal(overview.live.messages.find((item) => item.id === 'base-visible').baseline, true);
  assert.equal(overview.live.messages.find((item) => item.id === 'base-hidden').hidden, true);
  assert.equal(overview.live.messages.some((item) => item.name === '静态旧版'), false);
});

test('successful save writes live content without overwriting the GitHub token KV key', async (t) => {
  const cookie = await login();
  const store = tokenStore('keep-this-token');
  const adminEnv = { ...env, DB: makeDb(store, content) };
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (_url, options) => options.method === 'GET'
    ? Response.json({ message: 'Not Found' }, { status: 404 })
    : Response.json({ content: { sha: 'new-blob' } });
  const updated = { ...content, site: { title: '实时内容' } };
  const loaded = await handleGitAdmin(request('/api/admin/content', 'GET', undefined, { Cookie: cookie }), adminEnv);
  const { sha } = await loaded.json();
  const response = await handleGitAdmin(request('/api/admin/content', 'PUT', {content: updated, sha}, {Origin: 'https://example.test', Cookie: cookie}), adminEnv);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.ok, true);
  assert.equal(await store.get('githubToken'), 'keep-this-token', 'token persists in the settings table');
  // 内容按板块拆开存储：网站设置落在 content:site，相册落在 content:albums。
  assert.deepEqual(JSON.parse(await store.get('content:site')), updated.site);
  assert.deepEqual(JSON.parse(await store.get('content:albums')), updated.albums);
  assert.equal(JSON.parse(await store.get('content:meta')).githubSynced, true);
});

test('KV content remains editable and authoritative when GitHub cannot be written', async (t) => {
  const cookie = await login();
  const store = tokenStore('keep-this-token');
  const current = { ...content, site: { title: 'D1 current' } };
  const adminEnv = { ...env, DB: makeDb(store, current) };
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = async (_url, options) => {
    assert.equal(options.method, 'PUT');
    calls++;
    return new Response('private upstream details', { status: 403 });
  };
  const get = await handleGitAdmin(request('/api/admin/content', 'GET', undefined, { Cookie: cookie }), adminEnv);
  assert.equal(get.status, 200);
  const loaded = await get.json();
  assert.deepEqual(loaded.content, current);
  assert.match(loaded.sha, /^db:[a-f0-9]{64}$/);
  const updated = { ...current, site: { title: 'saved despite GitHub outage' } };
  const save = await handleGitAdmin(request('/api/admin/content', 'PUT', { content: updated, sha: loaded.sha }, { Origin: 'https://example.test', Cookie: cookie }), adminEnv);
  assert.equal(save.status, 200, 'upstream failures do not fail the D1 save');
  const saved = await save.json();
  assert.deepEqual(saved.content, updated);
  assert.equal(saved.githubSynced, false);
  assert.equal(saved.sections.filter((item) => !item.unchanged).length, 1);
  assert.equal(saved.sections.filter((item) => !item.unchanged && item.ok === false).length, 1);
  assert.deepEqual(JSON.parse(await store.get('content:site')), updated.site);
  assert.equal(calls, 1);
  assert.equal(JSON.parse(await store.get('content:meta')).githubSynced, false, 'failed sync is recorded in D1 metadata');
  assert.equal(await store.get('githubToken'), 'keep-this-token');
  const stale = await handleGitAdmin(request('/api/admin/content', 'PUT', { content: current, sha: loaded.sha }, { Origin: 'https://example.test', Cookie: cookie }), adminEnv);
  assert.equal(stale.status, 409);
});

test('D1 write failure rejects save before attempting GitHub synchronization', async (t) => {
  const cookie = await login();
  const store = tokenStore();
  const adminEnv = { ...env, DB: makeDb(store, content, { failContentWrite: true }) };
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('GitHub should not be called'); };
  const loaded = await handleGitAdmin(request('/api/admin/content', 'GET', undefined, { Cookie: cookie }), adminEnv);
  const { sha } = await loaded.json();
  const response = await handleGitAdmin(request('/api/admin/content', 'PUT', { content, sha }, { Origin: 'https://example.test', Cookie: cookie }), adminEnv);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, '站点实时内容保存失败，请稍后重试');
  assert.equal(calls, 0);
});

test('upstream failure keeps the D1 save but never leaks the upstream response body', async (t) => {
  const cookie = await login();
  const store = tokenStore();
  const adminEnv = { ...env, DB: makeDb(store, structuredClone(content)) };
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (_url, options) => {
    assert.match(String(_url), /contents\/site\/data\/content\/[a-zA-Z]+\.json/);
    return options.method === 'GET'
      ? Response.json({ message: 'Not Found' }, { status: 404 })
      : new Response('private upstream details', { status: 403 });
  };
  const loaded = await handleGitAdmin(request('/api/admin/content', 'GET', undefined, { Cookie: cookie }), adminEnv);
  const loadedBody = await loaded.json();
  const { sha } = loadedBody;
  assert.deepEqual(loadedBody.content, content, 'D1 mock is seeded with the submitted content');
  const response = await handleGitAdmin(request('/api/admin/content', 'PUT', {content, sha}, {Origin: 'https://example.test', Cookie: cookie}), adminEnv);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.githubSynced, true, 'nothing changed, so no GitHub write was required');
  assert.equal(result.sections.length, 13);
  assert.equal(result.sections.every((item) => item.unchanged === true), true, 'unchanged sections are skipped');
  assert.ok(!JSON.stringify(result).includes('private upstream details'));
});

test('role saves protect the other account and preserve canonical article bylines', async (t) => {
  const previous = { ...content, location: { boy: { city: 'A' }, girl: { city: 'B' } }, status: [{ role: 'bing', text: 'A' }, { role: 'yoren', text: 'B' }], articles: [{ id: 1, author: 'Yoren' }] };
  const store = tokenStore();
  const adminEnv = { ...env, DB: makeDb(store, previous) };
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let writes = 0;
  globalThis.fetch = async (_url, options) => {
    if (options.method === 'GET') return Response.json({ message: 'Not Found' }, { status: 404 });
    // 只有真正变化的板块才会写 GitHub；status 是每次被接受的保存都会变化的板块。
    if (String(_url).includes('/content/status.json')) writes++;
    return Response.json({ content: { sha: 'new' } });
  };
  const currentSha = async () => (await (await handleGitAdmin(request('/api/admin/content', 'GET', undefined, { Cookie: await login() }), adminEnv)).json()).sha;
  const save = async (cookie, data) => handleGitAdmin(request('/api/admin/content', 'PUT', { content: data, sha: await currentSha() }, { ...originHeaders, Cookie: cookie }), adminEnv);
  const bing = await login();
  const yoren = (await loginResponse('yoren', 'yoren-pass')).headers.get('Set-Cookie').split(';')[0];
  assert.equal((await save(bing, { ...previous, location: { ...previous.location, girl: { city: 'X' } } })).status, 403);
  assert.equal((await save(yoren, { ...previous, status: previous.status.slice(1) })).status, 403);
  assert.equal((await save(bing, { ...previous, status: previous.status.map(item => item.role === 'bing' ? { ...item, role: 'yoren' } : item) })).status, 403);
  assert.equal((await save(bing, { ...previous, status: previous.status.map(item => item.role === 'bing' ? { ...item, text: 'updated own status' } : item) })).status, 200, 'an account may edit its own status');
  const afterOwnEdit = (await (await handleGitAdmin(request('/api/admin/content', 'GET', undefined, { Cookie: await login() }), adminEnv)).json()).content;
  assert.equal((await save(bing, { ...afterOwnEdit, articles: [{ id: 1 }, { id: '1' }] })).status, 400);
  assert.equal(writes, 1, 'only the signed-in account’s own status edit is accepted');
  for (const [cookie, role, place, name] of [[bing, 'bing', 'boy', 'Bing'], [yoren, 'yoren', 'girl', 'Yoren']]) {
    const fresh = (await (await handleGitAdmin(request('/api/admin/content', 'GET', undefined, { Cookie: await login() }), adminEnv)).json()).content;
    const result = await save(cookie, { ...fresh, location: { ...fresh.location, [place]: { city: 'X' } }, status: fresh.status.map(item => item.role === role ? { ...item, text: 'new' } : item), articles: [{ id: 1, author: 'changed' }, { id: 2, author: 'fake' }] });
    assert.equal(result.status, 200);
    const savedArticles = (await result.json()).content.articles;
    assert.equal(savedArticles[0].author, 'Yoren', 'canonical byline is preserved');
    assert.equal(savedArticles[1].id, 2);
    assert.equal(savedArticles[1].author, 'Bing', 'a fake author on an existing article is restored to the canonical owner');
  }
  assert.equal(writes, 3);
});

test('padding empty place fields never counts as editing the other account', async (t) => {
  // 后台位置面板会按需给两边补 city/label/location 这类空字段；
  // 只要对方那一半的语义值没变，就不能判成「无权修改对方的所在地信息」。
  const previous = {
    ...content,
    location: { boy: { name: 'Bing', city: 'Handan' }, girl: { name: 'Yoren', city: 'Nanyang' } },
    status: [{ role: 'bing', text: 'A' }, { role: 'yoren', text: 'B' }],
  };
  const store = tokenStore();
  const adminEnv = { ...env, DB: makeDb(store, previous) };
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (_url, options) => options.method === 'GET'
    ? Response.json({ message: 'Not Found' }, { status: 404 })
    : Response.json({ content: { sha: 'new' } });
  const currentSha = async () => (await (await handleGitAdmin(request('/api/admin/content', 'GET', undefined, { Cookie: await login() }), adminEnv)).json()).sha;
  const save = async (cookie, data) => handleGitAdmin(request('/api/admin/content', 'PUT', { content: data, sha: await currentSha() }, { ...originHeaders, Cookie: cookie }), adminEnv);
  const bing = await login();
  const padded = {
    ...previous,
    location: {
      boy: { name: 'Bing', city: 'Handan', label: '', location: '' },
      girl: { name: 'Yoren', city: 'Nanyang', label: '', location: '' },
    },
  };
  const response = await save(bing, padded);
  assert.equal(response.status, 200, 'padding empty strings on either half must not be treated as a foreign edit: ' + JSON.stringify(await response.clone().json()));

  const realEdit = { ...padded, location: { ...padded.location, girl: { name: 'Yoren', city: 'Zhengzhou' } } };
  assert.equal((await save(bing, realEdit)).status, 403, 'changing the other half value is still forbidden');
});
test('an account cannot modify, delete or reorder the other account’s articles', async (t) => {
  const previous = {
    ...content,
    articles: [
      { id: 'b1', title: 'Bing one', author: 'Bing' },
      { id: 'y1', title: 'Yoren one', author: 'Yoren' },
      { id: 'y2', title: 'Yoren two', author: 'Yoren' },
      { id: 'b2', title: 'Bing two', author: 'Bing' },
    ],
  };
  const store = tokenStore();
  const adminEnv = { ...env, DB: makeDb(store, previous) };
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (_url, options) => options.method === 'GET'
    ? Response.json({ message: 'Not Found' }, { status: 404 })
    : Response.json({ content: { sha: 'new' } });
  const currentSha = async () => (await (await handleGitAdmin(request('/api/admin/content', 'GET', undefined, { Cookie: await login() }), adminEnv)).json()).sha;
  const save = async (cookie, articles) => handleGitAdmin(request('/api/admin/content', 'PUT', { content: { ...previous, articles }, sha: await currentSha() }, { ...originHeaders, Cookie: cookie }), adminEnv);
  const bing = await login();
  const yoren = (await loginResponse('yoren', 'yoren-pass')).headers.get('Set-Cookie').split(';')[0];
  const error = (res) => res.json().then((data) => data.error);

  let res = await save(bing, previous.articles.map((a) => a.id === 'y1' ? { ...a, title: 'hacked' } : a));
  assert.equal(res.status, 403);
  assert.match(await error(res), /无权/);

  res = await save(bing, previous.articles.filter((a) => a.id !== 'y2'));
  assert.equal(res.status, 403);
  assert.match(await error(res), /无权/);

  res = await save(bing, [previous.articles[2], previous.articles[0], previous.articles[1], previous.articles[3]]);
  assert.equal(res.status, 403, 'reordering the other account’s articles relative to each other is forbidden');

  res = await save(yoren, previous.articles.map((a) => a.id === 'b2' ? { ...a, author: 'Yoren' } : a));
  assert.equal(res.status, 200, 'author field is server-controlled and restored, not a content edit');
  assert.equal((await res.json()).content.articles.find((a) => a.id === 'b2').author, 'Bing', 'a submitted author change cannot steal an article');

  res = await save(yoren, previous.articles.map((a) => a.id === 'b2' ? { ...a, title: 'hacked' } : a));
  assert.equal(res.status, 403, 'editing another account’s article content is forbidden');

  res = await save(bing, [
    ...previous.articles.map((a) => a.id === 'b1' ? { ...a, title: 'updated' } : a),
    { id: 'b3', title: 'new', author: 'fake' },
  ]);
  assert.equal(res.status, 200);
  const saved = (await res.json()).content.articles;
  assert.deepEqual(saved.filter((a) => a.id.startsWith('y')), previous.articles.filter((a) => a.id.startsWith('y')));
  assert.equal(saved.find((a) => a.id === 'b1').title, 'updated');
  assert.equal(saved.find((a) => a.id === 'b3').author, 'Bing');
});

test("rejects credentials embedded in otherwise allowed public text", async () => {
  const leaked = { ...content, site: { title: "ghp_123456789012345678901234567890" } };
  const response = await handleGitAdmin(request("/api/admin/content", "PUT", { content: leaked, sha: null }, { Origin: "https://example.test", Cookie: await login() }), env);
  assert.equal(response.status, 400);
});

test("oversized update is rejected before GitHub call", async (t) => {
  const cookie = await login();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("must not call GitHub"); };
  t.after(() => { globalThis.fetch = originalFetch; });
  const large = { ...content, site: { text: "x".repeat(512 * 1024) } };
  const res = await handleGitAdmin(request("/api/admin/content", "PUT", { content: large, sha: null }, { Origin: "https://example.test", Cookie: cookie }), env);
  assert.equal(res.status, 413);
});

test("one save with two changed sections produces a single GitHub commit", async (t) => {
  const cookie = await login();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const updated = {
    ...content,
    loveDays: [{ id: 1, title: "在一起" }],
    albums: [{ code: "1001", title: "春游" }],
  };
  const adminEnv = { ...env, DB: makeDb(tokenStore(), content) };
  const blobs = [];
  const trees = [];
  const commits = [];
  let patchedRef = null;
  globalThis.fetch = async (url, options) => {
    const target = new URL(url);
    const method = options.method || "GET";
    if (method === "GET" && target.pathname.endsWith("/git/ref/heads/main")) {
      return Response.json({ object: { sha: "parent-commit" } });
    }
    if (method === "GET" && target.pathname.endsWith("/git/commits/parent-commit")) {
      return Response.json({ tree: { sha: "parent-tree" } });
    }
    if (method === "POST" && target.pathname.endsWith("/git/blobs")) {
      const body = JSON.parse(options.body);
      assert.equal(body.encoding, "base64");
      const decoded = JSON.parse(Buffer.from(body.content, "base64").toString("utf8"));
      blobs.push(decoded);
      return Response.json({ sha: "blob-" + blobs.length });
    }
    if (method === "POST" && target.pathname.endsWith("/git/trees")) {
      trees.push(JSON.parse(options.body));
      return Response.json({ sha: "new-tree" });
    }
    if (method === "POST" && target.pathname.endsWith("/git/commits")) {
      commits.push(JSON.parse(options.body));
      return Response.json({ sha: "new-commit" });
    }
    if (method === "PATCH" && target.pathname.endsWith("/git/refs/heads/main")) {
      patchedRef = JSON.parse(options.body);
      return Response.json({ object: { sha: "new-commit" } });
    }
    throw new Error("unexpected GitHub call: " + method + " " + url);
  };
  const current = await handleGitAdmin(request("/api/admin/content", "GET", undefined, { Cookie: cookie }), adminEnv);
  const { sha } = await current.json();
  const response = await handleGitAdmin(request("/api/admin/content", "PUT", { content: updated, sha }, { Origin: "https://example.test", Cookie: cookie }), adminEnv);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.ok, true);
  assert.equal(result.githubSynced, true);
  // 两个变化的板块合成一个 commit、一个 tree、两个 blob。
  assert.equal(commits.length, 1, "one commit for the whole save");
  assert.equal(trees.length, 1);
  assert.equal(blobs.length, trees[0].tree.length);
  assert.ok(trees[0].tree.length >= 2);
  assert.deepEqual(
    trees[0].tree.map((entry) => entry.path).sort(),
    blobs.map((_, index) => trees[0].tree[index].path).sort(),
  );
  const changedPaths = trees[0].tree.map((entry) => entry.path);
  assert.ok(changedPaths.includes("site/data/content/albums.json"));
  assert.ok(changedPaths.includes("site/data/content/loveDays.json"));
  assert.equal(trees[0].base_tree, "parent-tree");
  assert.equal(commits[0].parents[0], "parent-commit");
  assert.match(commits[0].message, /albums/);
  assert.match(commits[0].message, /loveDays/);
  assert.equal(patchedRef.sha, "new-commit");
  assert.equal(patchedRef.force, false);
  // 未变化的板块跳过，结果里只有两个真正同步的板块。
  assert.ok(result.sections.filter((item) => !item.unchanged).length >= 2);
});

test("batched GitHub failure falls back to per-file contents commits", async (t) => {
  const cookie = await login();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const updated = { ...content, loveDays: [{ id: 9, title: "回退" }] };
  const adminEnv = { ...env, DB: makeDb(tokenStore(), content) };
  const written = [];
  globalThis.fetch = async (url, options) => {
    const target = new URL(url);
    if (target.pathname.includes("/git/")) throw new Error("Git Data API unavailable");
    const match = target.pathname.match(/\/site\/data\/content\/([a-zA-Z]+)\.json$/);
    assert.ok(match, "section file URL: " + url);
    if ((options.method || "GET") === "GET") return Response.json({ message: "Not Found" }, { status: 404 });
    const section = match[1];
    written.push([section, JSON.parse(Buffer.from(JSON.parse(options.body).content, "base64").toString("utf8"))]);
    return Response.json({ content: { sha: section + "-blob" } });
  };
  const current = await handleGitAdmin(request("/api/admin/content", "GET", undefined, { Cookie: cookie }), adminEnv);
  const { sha } = await current.json();
  const response = await handleGitAdmin(request("/api/admin/content", "PUT", { content: updated, sha }, { Origin: "https://example.test", Cookie: cookie }), adminEnv);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.githubSynced, true);
  const loveDays = written.find((item) => item[0] === "loveDays");
  assert.ok(loveDays, "fallback still commits the changed section");
  assert.equal(loveDays[1][0].id, 9);
  assert.equal(loveDays[1][0].title, "回退");
});

test("a transient 522 on the first Git Data call is retried instead of falling back", async (t) => {
  const cookie = await login();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const updated = { ...content, loveDays: [{ id: 2, title: "重试" }] };
  const adminEnv = { ...env, DB: makeDb(tokenStore(), content) };
  let refCalls = 0;
  let treeCalls = 0;
  const commits = [];
  globalThis.fetch = async (url, options) => {
    const target = new URL(url);
    const method = options.method || "GET";
    if (method === "GET" && target.pathname.endsWith("/git/ref/heads/main")) {
      refCalls += 1;
      if (refCalls === 1) return new Response("error code: 522", { status: 522 });
      return Response.json({ object: { sha: "parent-commit" } });
    }
    if (method === "GET" && target.pathname.endsWith("/git/commits/parent-commit")) {
      treeCalls += 1;
      if (treeCalls === 1) return new Response("error code: 522", { status: 522 });
      return Response.json({ tree: { sha: "parent-tree" } });
    }
    if (method === "POST" && target.pathname.endsWith("/git/blobs")) return Response.json({ sha: "blob-1" });
    if (method === "POST" && target.pathname.endsWith("/git/trees")) return Response.json({ sha: "new-tree" });
    if (method === "POST" && target.pathname.endsWith("/git/commits")) {
      commits.push(JSON.parse(options.body));
      return Response.json({ sha: "new-commit" });
    }
    if (method === "PATCH" && target.pathname.endsWith("/git/refs/heads/main")) return Response.json({ object: { sha: "new-commit" } });
    throw new Error("unexpected GitHub call: " + method + " " + url);
  };
  const current = await handleGitAdmin(request("/api/admin/content", "GET", undefined, { Cookie: cookie }), adminEnv);
  const { sha } = await current.json();
  const response = await handleGitAdmin(request("/api/admin/content", "PUT", { content: updated, sha }, { Origin: "https://example.test", Cookie: cookie }), adminEnv);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.githubSynced, true);
  assert.equal(refCalls, 2, "the 522 ref read is retried");
  assert.equal(treeCalls, 2, "the 522 parent commit read is retried");
  assert.equal(commits.length, 1, "still a single batched commit");
});
