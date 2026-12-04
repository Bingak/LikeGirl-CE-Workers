import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import worker from "./index.js";

const here = dirname(fileURLToPath(import.meta.url));
const assets = resolve(here, "assets");
const env = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };

test("emoji manifest is valid and references locally available emoji images", () => {
  const manifest = JSON.parse(readFileSync(resolve(assets, "OwO", "emoji.json"), "utf8"));
  assert.ok(Object.keys(manifest).length >= 2);
  let count = 0;
  for (const group of Object.values(manifest)) {
    const items = Array.isArray(group) ? group : group.container || Object.values(group);
    for (const emoji of items) {
      const path = typeof emoji === "string" ? emoji : emoji.icon || emoji.url || emoji.image || emoji.path;
      assert.equal(typeof path, "string");
      const clean = path.replace(/^\.\//, "").replace(/^\//, "");
      const candidates = [resolve(assets, clean), resolve(assets, "OwO/images", clean)];
      assert.ok(candidates.some((candidate) => existsSync(candidate)), `missing emoji asset: ${clean}`);
      count += 1;
    }
  }
  assert.ok(count >= 30, `expected a full emoji set, got ${count}`);
});

test("QQ info service returns a QQ-specific avatar URL", async () => {
  const response = await worker.fetch(new Request("https://example.test/services/info-service.php", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ action: "qq", qq: "123456789" }),
  }), env);
  const result = await response.json();
  assert.equal(result.Status, true);
  assert.match(result.data.avatar, /q1\.qlogo\.cn\/g\?b=qq&nk=123456789&s=100/);
});
