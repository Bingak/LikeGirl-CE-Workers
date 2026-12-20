const UPLOAD_URL = "https://img.lonelybing.top/upload";
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_FILE_BYTES + 64 * 1024;
const ALLOWED_ORIGIN = new URL(UPLOAD_URL).origin;

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

const ADMIN_COOKIE = "git_admin";
const ADMIN_TTL_MS = 14 * 24 * 60 * 60 * 1000;
function cookieValue(request) {
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === ADMIN_COOKIE) return value.join("=");
  }
  return "";
}
function b64urlBytes(text) {
  try { return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4)), c => c.charCodeAt(0)); }
  catch (_) { return null; }
}
async function authenticatedAdmin(request, env) {
  const secret = typeof env?.ADMIN_SESSION_SECRET === "string" ? env.ADMIN_SESSION_SECRET : "";
  if (!secret) return false;
  const token = cookieValue(request), split = token.lastIndexOf(".");
  if (split < 1) return false;
  const payload = token.slice(0, split), signature = token.slice(split + 1);
  try {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const expectedBytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
    const expectedUrlSafe = btoa(String.fromCharCode(...expectedBytes)).split("+").join("-").split("/").join("_").replace(/=+$/g, "");
    if (!constantTimeEqual(signature, expectedUrlSafe)) return false;
    const bytes = b64urlBytes(payload);
    if (!bytes) return false;
    const data = JSON.parse(new TextDecoder().decode(bytes));
    return ["bing", "yoren"].includes(data.role) && Number.isInteger(data.exp) && data.exp > Date.now() && data.exp <= Date.now() + ADMIN_TTL_MS + 60_000;
  } catch (_) { return false; }
}
function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try { return new URL(origin).origin === new URL(request.url).origin; }
  catch (_) { return false; }
}

// The self-hosted ImgBed instance sits behind Cloudflare bot protection which
// rejects requests that do not look like a real browser. Worker fetches send
// "Cloudflare-Workers" by default and get a 403 "Just a moment" challenge.
const UPSTREAM_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ALLOWED_UPLOAD_FOLDERS = new Set(["Love/XiangCe", "Love/QingDan", "Love/DianDi", "Love/GuiJi"]);
function sanitizeFolder(input) {
  let folder = String(input || "").trim();
  if (folder.startsWith("/")) folder = folder.slice(1);
  folder = folder.replace(/\\/g, "/");
  return ALLOWED_UPLOAD_FOLDERS.has(folder) ? folder : "";
}

// Only WebP / JPEG / PNG may reach the image host. The admin UI always converts
// before uploading, but the endpoint is public to logged-in editors, so verify the
// real bytes instead of trusting the multipart Content-Type.
const ALLOWED_IMAGE_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);
function sniffImageType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === "RIFF"
    && String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WEBP") return "image/webp";
  return "";
}

function resultFromUpstream(payload, fileName, contentType) {
  let item = payload;
  if (Array.isArray(item)) item = item[0];
  if (item && typeof item === "object" && item.data && typeof item.data === "object") item = item.data;
  const src = typeof item === "string" ? item : item?.src || item?.url || item?.link;
  if (typeof src !== "string" || !src) return null;
  try {
    const url = new URL(src, ALLOWED_ORIGIN);
    if (url.hostname !== new URL(ALLOWED_ORIGIN).hostname) return null;
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    // The image host echoes back "http://" whenever the request reaches it from
    // another Cloudflare Worker, so normalize to https instead of rejecting the
    // upload; the origin always serves the same file over TLS.
    const safe = new URL(url.href);
    safe.protocol = "https:";
    return { url: safe.href, pathname: safe.pathname, name: fileName, type: contentType };
  } catch (_) { return null; }
}

/** Authenticated adapter for the ImgBed `/upload` multipart API. */
export async function handleMediaUpload(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/media/upload") return null;
  const cors = { "Access-Control-Allow-Origin": new URL(request.url).origin, "Vary": "Origin" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Max-Age": "86400" } });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, { ...cors, Allow: "POST, OPTIONS" });
  if (!sameOrigin(request)) return json({ error: "Cross-origin request denied" }, 403, cors);
  const upstreamToken = typeof env?.IMGBED_TOKEN === "string" ? env.IMGBED_TOKEN : "";
  if (!upstreamToken) return json({ error: "Media upload is not configured" }, 503, cors);
  if (!await authenticatedAdmin(request, env)) return json({ error: "Unauthorized" }, 401, cors);
  const declaredSize = Number(request.headers.get("Content-Length") || 0);
  if (declaredSize > MAX_REQUEST_BYTES) return json({ error: "Upload exceeds 100 MB limit" }, 413, cors);
  if (!/^multipart\/form-data\b/i.test(request.headers.get("Content-Type") || "")) return json({ error: "Expected multipart/form-data" }, 415, cors);
  let form;
  try { form = await request.formData(); }
  catch (_) { return json({ error: "Invalid multipart upload" }, 400, cors); }
  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function" || typeof file.name !== "string") return json({ error: "Missing file field" }, 400, cors);
  if (file.size < 1) return json({ error: "File is empty" }, 400, cors);
  if (file.size > MAX_FILE_BYTES) return json({ error: "Upload exceeds 100 MB limit" }, 413, cors);
  const originalName = file.name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 180);
  if (!originalName || originalName === "." || originalName === "..") return json({ error: "Invalid file name" }, 400, cors);
  const type = file.type;
  if (!type || !(type.startsWith("image/") || type.startsWith("video/"))) {
    return json({ error: "Only raster images and videos are supported" }, 415, cors);
  }
  if (type.startsWith("image/")) {
    if (!ALLOWED_IMAGE_TYPES.has(type)) {
      return json({ error: "Only WebP, JPEG or PNG images are supported" }, 415, cors);
    }
    let head = new Uint8Array(0);
    try { head = new Uint8Array(await file.slice(0, 16).arrayBuffer()); } catch (_) { head = new Uint8Array(0); }
    const sniffed = sniffImageType(head);
    if (sniffed && sniffed !== type) {
      return json({ error: "Image content does not match its declared type" }, 415, cors);
    }
    if (!sniffed) {
      return json({ error: "Only WebP, JPEG or PNG images are supported" }, 415, cors);
    }
  }
  const forward = new FormData();
  forward.append("file", file, originalName);
  const folder = sanitizeFolder(form.get("folder"));
  const upstreamUrl = new URL(UPLOAD_URL);
  upstreamUrl.searchParams.set("responseFormat", "object");
  upstreamUrl.searchParams.set("returnFormat", "full");
  if (type.startsWith("image/")) upstreamUrl.searchParams.set("serverCompress", "false");
  if (folder) upstreamUrl.searchParams.set("uploadFolder", folder);
  const upstreamHeaders = {
    Authorization: `Bearer ${upstreamToken}`,
    "User-Agent": UPSTREAM_USER_AGENT,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    Origin: ALLOWED_ORIGIN,
    Referer: `${ALLOWED_ORIGIN}/`,
  };
  // ImgBed sits behind Cloudflare bot protection and intermittently answers
  // Worker requests with a transient 403 challenge (or a 401/429 blip) even
  // when the exact same token succeeds from a browser. Retry those a few
  // times before surfacing an error so a batch upload does not fail
  // file-by-file. A successful response (or a genuine 4xx) is not retried.
  const MAX_UPLOAD_ATTEMPTS = 3;
  let upstream = null, text = "", upstreamStatus = 0;
  try {
    for (let attempt = 1; attempt <= MAX_UPLOAD_ATTEMPTS; attempt++) {
      upstream = await fetch(upstreamUrl, { method: "POST", headers: upstreamHeaders, body: forward });
      text = await upstream.text();
      upstreamStatus = upstream.status;
      if (upstream.ok) break;
      const retryable = upstreamStatus === 401 || upstreamStatus === 403 || upstreamStatus === 429 || upstreamStatus >= 500;
      if (!retryable || attempt === MAX_UPLOAD_ATTEMPTS) break;
      await new Promise(resolve => setTimeout(resolve, 200 * attempt));
    }
  } catch (_) { return json({ error: "Image host unavailable" }, 502, cors); }
  if (!upstream.ok) {
    const upstreamAuth = upstreamStatus === 401 || upstreamStatus === 403;
    return json({
      error: upstreamAuth ? "Image host authorization failed" : "Image host rejected the upload",
      code: upstreamAuth ? "upstream_auth" : "upstream_rejected",
      status: upstreamStatus,
    }, 502, cors);
  }
  let payload;
  try { payload = JSON.parse(text); } catch (_) { return json({ error: "Image host returned an invalid response" }, 502, cors); }
  const result = resultFromUpstream(payload, originalName, type);
  if (!result) return json({ error: "Image host response did not contain a safe file URL" }, 502, cors);
  return json({ success: true, data: result }, 201, cors);
}
