import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { handleMediaUpload } from "./media.js";
import { ADMIN_SESSION_TTL } from "./git-admin.js";

const adminSecret = "test-session-secret";
const uploadToken = "test-imgbed-token";
const env = { ADMIN_SESSION_SECRET: adminSecret, IMGBED_TOKEN: uploadToken };
const ADMIN_TTL_MS = ADMIN_SESSION_TTL * 1000;
function cookie(secret = adminSecret, role = "bing", exp = Date.now() + 60_000) {
  const payload = Buffer.from(JSON.stringify({ role, exp })).toString("base64url");
  return `git_admin=${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`;
}
// Real PNG magic bytes: the upload endpoint now sniffs the first bytes so a
// declared image/png that is not actually a PNG gets rejected.
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0, 0, 0, 0]);
function uploadRequest(file = new File([PNG_BYTES], "photo.png", { type: "image/png" }), extra = {}) {
  const form = new FormData();
  if (file) form.append("file", file);
  if (extra.folder) form.append("folder", extra.folder);
  return new Request("https://site.example/api/media/upload", {
    method: "POST", headers: { Cookie: cookie(), ...(extra.headers || {}) }, body: form,
  });
}

test("unrelated routes pass through, unsupported method rejected", async () => {
  assert.equal(await handleMediaUpload(new Request("https://site.example/elsewhere"), env), null);
  assert.equal((await handleMediaUpload(new Request("https://site.example/api/media/upload"), env)).status, 405);
});

test("upload requires a valid signed admin session and configured upstream token", async () => {
  assert.equal((await handleMediaUpload(uploadRequest(), { ADMIN_SESSION_SECRET: adminSecret })).status, 503);
  for (const headers of [{ Cookie: "" }, { Cookie: "git_admin=bad" }, { Cookie: cookie(adminSecret, "guest") }, { Cookie: cookie(adminSecret, "bing", Date.now() - 1) }]) {
    const req = uploadRequest(undefined, { headers });
    assert.equal((await handleMediaUpload(req, env)).status, 401);
  }
});

test("accepts a correctly signed admin cookie", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json([{ src: "https://img.lonelybing.top/file/session-ok" }]);
  t.after(() => { globalThis.fetch = originalFetch; });
  const response = await handleMediaUpload(uploadRequest(), env);
  assert.equal(response.status, 201);
});

test("upstream auth failures are reported without leaking the response body", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("secret upstream body", { status: 401 });
  t.after(() => { globalThis.fetch = originalFetch; });
  const response = await handleMediaUpload(uploadRequest(), env);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "Image host authorization failed", code: "upstream_auth", status: 401 });
});

test("retries a transient upstream challenge before succeeding", async t => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return new Response("Just a moment", { status: 403 });
    return Response.json([{ src: "https://img.lonelybing.top/file/ok.png" }]);
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const response = await handleMediaUpload(uploadRequest(), env);
  assert.equal(response.status, 201);
  assert.equal(calls, 2);
});

test("valid multipart upload forwards token only to fixed ImgBed endpoint", async t => {
  const originalFetch = globalThis.fetch;
  let called = 0;
  globalThis.fetch = async (url, init) => {
    called++;
    assert.equal(String(url), "https://img.lonelybing.top/upload?responseFormat=object&returnFormat=full&serverCompress=false&uploadFolder=Love%2FQingDan");
    assert.equal(init.method, "POST");
    assert.equal(init.headers.Authorization, `Bearer ${uploadToken}`);
    // The image host sits behind a Cloudflare bot challenge that rejects the Worker's default UA.
    assert.match(init.headers["User-Agent"], /^Mozilla\/5\.0 .*Chrome\//);
    assert.equal(init.body.get("file").name, "photo.png");
    return Response.json([{ src: "https://img.lonelybing.top/file/abc123" }]);
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const response = await handleMediaUpload(uploadRequest(undefined, { folder: "Love/QingDan" }), env);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { success: true, data: { url: "https://img.lonelybing.top/file/abc123", pathname: "/file/abc123", name: "photo.png", type: "image/png" } });
  assert.equal(called, 1);
});

test("only the four configured media folders are forwarded", async t => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async url => { urls.push(String(url)); return Response.json([{ src: "https://img.lonelybing.top/file/abc123" }]); };
  t.after(() => { globalThis.fetch = originalFetch; });
  for (const folder of ["/Love/XiangCe", "Love/QingDan", "Love/DianDi", "Love/GuiJi", "../../admin"]) {
    const response = await handleMediaUpload(uploadRequest(undefined, { folder }), env);
    assert.equal(response.status, 201);
  }
  assert.equal(urls.filter(url => url.includes("uploadFolder=")).length, 4);
  assert.ok(urls.some(url => !url.includes("uploadFolder=")));
});

test("normalizes the http URL the image host echoes back from a Worker", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json([{ src: "http://img.lonelybing.top/file/abc123" }]);
  t.after(() => { globalThis.fetch = originalFetch; });
  const response = await handleMediaUpload(uploadRequest(), env);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { success: true, data: { url: "https://img.lonelybing.top/file/abc123", pathname: "/file/abc123", name: "photo.png", type: "image/png" } });
});

test("rejects unsupported MIME types before contacting ImgBed", async t => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; return Response.json([{ src: "https://img.lonelybing.top/file/a" }]); };
  t.after(() => { globalThis.fetch = originalFetch; });
  const form = new FormData(); form.append("file", new File(["x"], "script.js", { type: "application/javascript" }));
  const request = new Request("https://site.example/api/media/upload", { method: "POST", headers: { Cookie: cookie() }, body: form });
  const response = await handleMediaUpload(request, env);
  assert.equal(response.status, 415);
  assert.equal(called, false);
});

test("rejects bad multipart, missing file, and unsafe upstream URLs",  async t => {
  const bad = new Request("https://site.example/api/media/upload", { method: "POST", headers: { Cookie: cookie(), "Content-Type": "application/json" }, body: "{}" });
  assert.equal((await handleMediaUpload(bad, env)).status, 415);
  assert.equal((await handleMediaUpload(uploadRequest(null), env)).status, 400);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json([{ src: "https://evil.example/x" }]);
  t.after(() => { globalThis.fetch = originalFetch; });
  assert.equal((await handleMediaUpload(uploadRequest(), env)).status, 502);
});

test("blocks cross-origin browser requests", async () => {
  const request = uploadRequest();
  const headers = new Headers(request.headers);
  headers.set("Origin", "https://evil.example");
  const blocked = new Request(request.url, { method: "POST", headers, body: request.body, duplex: "half" });
  assert.equal((await handleMediaUpload(blocked, env)).status, 403);
});

test("rejects image types outside WebP / JPEG / PNG", async t => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; return Response.json([{ src: "https://img.lonelybing.top/file/a" }]); };
  t.after(() => { globalThis.fetch = originalFetch; });
  const bmp = new File([new Uint8Array([0x42, 0x4d, 0, 0])], "photo.bmp", { type: "image/bmp" });
  const avif = new File([new Uint8Array([0, 0, 0, 24])], "photo.avif", { type: "image/avif" });
  const svg = new File([new Uint8Array([0x3c, 0x73, 0x76, 0x67])], "icon.svg", { type: "image/svg+xml" });
  for (const file of [bmp, avif, svg]) {
    assert.equal((await handleMediaUpload(uploadRequest(file), env)).status, 415);
  }
  assert.equal(called, false);
});

test("rejects a png whose bytes are not actually a png", async t => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; return Response.json([{ src: "https://img.lonelybing.top/file/a" }]); };
  t.after(() => { globalThis.fetch = originalFetch; });
  const fake = new File([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], "photo.png", { type: "image/png" });
  assert.equal((await handleMediaUpload(uploadRequest(fake), env)).status, 415);
  assert.equal(called, false);
});

test("accepts webp and jpeg magic bytes", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json([{ src: "https://img.lonelybing.top/file/ok" }]);
  t.after(() => { globalThis.fetch = originalFetch; });
  const webp = new File([new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])], "a.webp", { type: "image/webp" });
  assert.equal((await handleMediaUpload(uploadRequest(webp), env)).status, 201);
  const jpeg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "a.jpg", { type: "image/jpeg" });
  assert.equal((await handleMediaUpload(uploadRequest(jpeg), env)).status, 201);
});
