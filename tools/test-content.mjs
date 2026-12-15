// Checks the content build before anything is published:   node tools/test-content.mjs
// Builds a small made-up repository (one published article, one draft, a broken file, a document) in
// _test/ and checks what reaches the public site. Uses the real site/index.html.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, markdown, readEntry } from "./build-content.mjs";

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEST = join(HERE, "_test");
let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
  console.log(`ok  ${name}`);
};

// ---------------------------------------------------------------- Markdown
check("text is escaped and raw HTML stays text", () => {
  const html = markdown('<script>alert("x")</script> & <b>bold</b>');
  assert.ok(!html.includes("<script>") && !html.includes("<b>"));
  assert.ok(html.includes("&lt;script&gt;"));
});
check("only http(s) and mailto links are kept", () => {
  const html = markdown("[a](javascript:alert(1)) [b](https://example.org) [c](mailto:x@example.org) [d](data:text/html,hi)");
  assert.ok(!/href="(javascript|data):/i.test(html));
  assert.ok(html.includes('<a href="https://example.org" rel="noopener">b</a>'));
  assert.ok(html.includes('<a href="mailto:x@example.org">c</a>'));
});
check("headings start at h2, lists, quotes, emphasis and line breaks", () => {
  const html = markdown("# Title\n\n### Sub\n\n- one\n- **two**\n\n1. first\n2. _second_\n\n> quoted\n\nline  \nbreak and snake_case_word");
  assert.ok(html.includes("<h2>Title</h2>") && html.includes("<h3>Sub</h3>"));
  assert.ok(html.includes("<ul><li>one</li><li><strong>two</strong></li></ul>"));
  assert.ok(html.includes("<ol><li>first</li><li><em>second</em></li></ol>"));
  assert.ok(html.includes("<blockquote><p>quoted</p></blockquote>"));
  assert.ok(html.includes("line<br>break and snake_case_word"));
});
check("attribute values cannot break out", () => {
  const html = markdown('[x](https://example.org/"onmouseover="alert(1))');
  assert.ok(!html.includes('"onmouseover="'));
});
check("an entry in the CMS layout is read per language", () => {
  const { shared, text } = readEntry({ en: { title: "T", status: "published", date: "2026-01-02" }, de: { title: "D" } });
  assert.equal(shared.status, "published");
  assert.equal(text.de.title, "D");
});

// ---------------------------------------------------------------- a whole build
rmSync(TEST, { recursive: true, force: true });
const put = (path, content) => {
  mkdirSync(dirname(join(TEST, path)), { recursive: true });
  writeFileSync(join(TEST, path), typeof content === "string" || Buffer.isBuffer(content) ? content : JSON.stringify(content));
};
cpSync(join(HERE, "site", "index.html"), join(TEST, "site", "index.html"));
cpSync(join(HERE, "site", "blog"), join(TEST, "site", "blog"), { recursive: true });
put("config/site.json", { siteUrl: "https://example.org/preview/", newsletter: { endpoint: "" } });
put("content/media/public.png", readFileSync(join(HERE, "site", "blog", "cover-default.png")));
put("content/media/secret.png", readFileSync(join(HERE, "site", "blog", "cover-default.png")));
put("content/posts/visible-article.json", {
  en: { title: "Visible <article>", summary: "Short & clear.", date: "2026-11-11T10:00:00Z", status: "published", category: "events", cover: "/content/media/public.png", cover_alt: "Partners in the lab", body: "Hello **world**." },
  de: { title: "Sichtbarer Beitrag", summary: "Kurz.", body: "" },
});
put("content/posts/hidden-draft.json", { en: { title: "Hidden draft", summary: "Not yet.", date: "2026-12-01", status: "draft", cover: "/content/media/secret.png", body: "Secret" } });
put("content/posts/broken.json", "{ not json");
put("content/posts/Bad Name.json", { en: { title: "x", summary: "y", date: "2026-01-01", status: "published" } });
put("content/documents/d1.pdf", "%PDF-1.4 test");
put("content/deliverables/d1.json", { en: { title: "Needs analysis", code: "D2.1", date: "2027-03-01", status: "published", file: "/content/documents/d1.pdf", description: "Report" } });
put("content/deliverables/d2.json", { en: { title: "Planned only", status: "draft" } });

const result = build({ root: TEST, out: "_out" });
const out = (path) => join(TEST, "_out", path);
const blog = JSON.parse(readFileSync(out("data/blog.json"), "utf8"));

check("only published articles are in the site data", () => {
  assert.deepEqual(blog.posts.map((post) => post.slug), ["visible-article"]);
  assert.ok(!readFileSync(out("data/blog.json"), "utf8").includes("Hidden draft"));
  assert.ok(result.drafts.includes("content/posts/hidden-draft.json"));
});
check("a draft's picture and page are not published", () => {
  assert.ok(existsSync(out("media/public.png")));
  assert.ok(!existsSync(out("media/secret.png")));
  assert.ok(!existsSync(out("en/blog/hidden-draft/index.html")));
});
check("broken files and bad names are left out with a warning", () => {
  assert.ok(result.warnings.some((w) => w.includes("broken.json")));
  assert.ok(result.warnings.some((w) => w.includes("Bad Name.json")));
});
check("article data: date, cover size, languages, Markdown", () => {
  const [post] = blog.posts;
  assert.equal(post.date, "2026-11-11");
  assert.deepEqual(post.cover, { src: "media/public.png", width: 1200, height: 630 });
  assert.deepEqual(Object.keys(post.i18n), ["en", "de"]);
  assert.equal(post.i18n.en.html, "<p>Hello <strong>world</strong>.</p>");
  assert.equal(post.i18n.de.html, post.i18n.en.html, "an empty translation shows the English text");
});
check("each language has a share page with its own Open Graph data", () => {
  const en = readFileSync(out("en/blog/visible-article/index.html"), "utf8");
  assert.ok(en.includes('<base href="../../../">'));
  assert.ok(en.includes("<title>AI.ROBOTECH | Visible &lt;article&gt;</title>"));
  assert.ok(en.includes('<meta property="og:title" content="Visible &lt;article&gt;">'));
  assert.ok(en.includes('<meta property="og:url" content="https://example.org/preview/en/blog/visible-article/">'));
  assert.ok(en.includes('<meta property="og:image" content="https://example.org/preview/media/public.png">'));
  assert.ok(en.includes('<meta property="og:image:alt" content="Partners in the lab">'));
  const de = readFileSync(out("de/blog/visible-article/index.html"), "utf8");
  assert.ok(de.includes('<html lang="de">') && de.includes('content="Sichtbarer Beitrag"'));
  const it = readFileSync(out("it/blog/visible-article/index.html"), "utf8");
  assert.ok(it.includes('<html lang="en">'), "an untranslated language shows the English text");
});
check("deliverables: published ones only, with file type and size", () => {
  const { items } = JSON.parse(readFileSync(out("data/deliverables.json"), "utf8"));
  assert.equal(items.length, 1);
  assert.equal(items[0].code, "D2.1");
  assert.deepEqual(items[0].file, { src: "documents/d1.pdf", type: "PDF", size: "1 KB", mime: "application/pdf" });
});
check("start page and 404 page carry the site's link preview", () => {
  const index = readFileSync(out("index.html"), "utf8");
  assert.ok(index.includes('<meta property="og:image" content="https://example.org/preview/blog/cover-default.png">'));
  assert.ok(!index.includes("<base "));
  assert.ok(readFileSync(out("404.html"), "utf8").includes('<base href="/preview/">'));
  assert.deepEqual(JSON.parse(readFileSync(out("data/site.json"), "utf8")), { newsletter: { endpoint: "" } });
});

rmSync(TEST, { recursive: true, force: true });
console.log(`\n${passed} checks passed.`);
