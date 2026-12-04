import test from "node:test";
import assert from "node:assert/strict";
import { renderArticlePage, sanitizeArticleHtml } from "./article-pages.js";

test("sanitize keeps benign article structure and visual styles", () => {
  const result = sanitizeArticleHtml('<h2 style="color:#345; text-align:center; position:fixed">Hi</h2><p class="lead">Text <strong>bold</strong></p>');
  assert.match(result, /<h2 style="color:#345;text-align:center">Hi<\/h2>/);
  assert.match(result, /<p class="lead">Text <strong>bold<\/strong><\/p>/);
  assert.doesNotMatch(result, /position/);
});

test("sanitize removes executable markup, event handlers, and unsafe URLs", () => {
  const result = sanitizeArticleHtml('<script>alert(1)</script><img src="javascript:alert(1)" onerror="alert(1)"><a href="data:text/html,evil">x</a><p onclick="x" style="background:url(javascript:x)">ok</p>');
  assert.equal(result, '<img><a>x</a><p>ok</p>');
});

test("sanitize permits safe relative and HTTPS links and hardens blank target", () => {
  const result = sanitizeArticleHtml('<a href="/read?id=2" target="_blank">relative</a><a href="https://example.com">external</a>');
  assert.match(result, /href="\/read\?id=2" target="_blank" rel="noopener noreferrer"/);
  assert.match(result, /href="https:\/\/example\.com"/);
});

test("sanitizer closes malformed allowed tags and preserves escaped text", () => {
  assert.equal(sanitizeArticleHtml('<p>2 < 3 & "x"<b>yes'), '<p>2 &lt; 3 &amp; &quot;x&quot;&lt;b&gt;yes</p>');
});

test("renderer escapes metadata, emits document shell and responsive media styling", () => {
  const html = renderArticlePage({ id: '" onmouseover="x', title: '<hello>', author: 'A&B', date: '2025-03-04', bodyHtml: '<img src="/photo.jpg"><p>Hi</p>' });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /data-article-id="&quot; onmouseover=&quot;x"/);
  assert.match(html, /<title>&lt;hello&gt;<\/title>/);
  assert.match(html, /A&amp;B/);
  assert.match(html, /\.body img,\.body video,\.body iframe\{display:block;width:auto;height:auto;max-width:min\(100%,560px\)/);
  assert.match(html, /<img src="\/photo\.jpg">/);
  assert.throws(() => renderArticlePage(null), /article must be an object/);
});

test("renderer offers an accessible close control back to the notes list", () => {
  const html = renderArticlePage({ id: 7, title: "T", bodyHtml: "<p>x</p>" });
  assert.match(html, /<a href="\/articles\.php" class="article-close" aria-label="关闭文章" title="关闭">×<\/a>/);
  assert.match(html, /\.article-close\{position:fixed;top:18px;right:18px;width:44px;height:44px/);
  assert.match(html, /\.article-close:hover,\.article-close:focus-visible\{/);
  assert.match(html, /@media\(max-width:520px\)\{\.article-close\{top:12px;right:12px/);
});
