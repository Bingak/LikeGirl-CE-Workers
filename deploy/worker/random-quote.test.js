import test from "node:test";
import assert from "node:assert/strict";
import worker from "./index.js";

// liveData() only projects D1-backed sections, so built-in data such as
// random_quote must fall back to the build snapshot; otherwise the quote
// endpoint always serves the single hardcoded fallback line.
function env() {
  return {
    ASSETS: {
      fetch: async () => new Response("asset", { status: 200 }),
    },
  };
}

async function getQuote(path) {
  const response = await worker.fetch(new Request("https://example.test" + path), env());
  assert.equal(response.status, 200);
  return response.json();
}

test("random quote GET draws from the 30 built-in quotes", async () => {
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    const data = await getQuote("/services/random_quote.php");
    assert.ok(data.text, "quote text must be present");
    assert.equal(data.quotes, 30, "all built-in quotes must be available");
    seen.add(data.text);
  }
  assert.ok(seen.size > 1, "repeated requests must return different quotes");
});
