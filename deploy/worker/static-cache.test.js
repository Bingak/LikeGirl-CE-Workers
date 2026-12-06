import test from "node:test";
import assert from "node:assert/strict";
import worker from "./index.js";

// Every asset probe is a HEAD request; the body fetch is a GET. Both must
// succeed so fetchAsset reaches the cacheable path. Query-captured HTML
// variants (`<asset>__<query>.html`) must 404 so the plain asset resolves.
function assetEnv(contentType) {
  return {
    ASSETS: {
      fetch: async (request) => {
        const path = new URL(request.url).pathname;
        if (path.includes("__")) return new Response(null, { status: 404 });
        if (request.method === "HEAD") return new Response(null, { status: 200 });
        return new Response("asset-body", {
          status: 200,
          headers: { "Content-Type": contentType },
        });
      },
    },
  };
}

async function fetchAsset(path, { contentType = "text/css", method = "GET" } = {}) {
  return worker.fetch(new Request("https://example.test" + path, { method }), assetEnv(contentType));
}

test("build-versioned static assets are cached immutably", async () => {
  const response = await fetchAsset("/Style/vendor/google-fonts/fonts.css?wm=dd89348a&v=1.0.21");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
});

test("unversioned static assets keep a short browser TTL", async () => {
  const response = await fetchAsset("/Style/vendor/google-fonts/fonts.css");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=3600");
});

test("versioned binary uploads are cached immutably", async () => {
  const response = await fetchAsset("/uploads/me_bing.jpg?wm=dd89348a&v=1.0.21", {
    contentType: "image/jpeg",
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
});

test("saved HTML pages never get a browser cache", async () => {
  const response = await fetchAsset("/about.php?wm=dd89348a&v=1.0.21", {
    contentType: "text/html",
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("HEAD responses follow the same cache policy", async () => {
  const response = await fetchAsset("/Style/vendor/google-fonts/fonts.css?wm=dd89348a&v=1.0.21", {
    method: "HEAD",
  });
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
});

test("plain http requests are redirected to https", async () => {
  const response = await worker.fetch(new Request("http://love.lonelybing.top/messages.php?page=2"), assetEnv("text/html"));
  assert.equal(response.status, 301);
  assert.equal(response.headers.get("Location"), "https://love.lonelybing.top/messages.php?page=2");
});

test("local development over http keeps working", async () => {
  const response = await worker.fetch(new Request("http://127.0.0.1:8787/about.php"), assetEnv("text/html"));
  assert.equal(response.status, 200);
});
