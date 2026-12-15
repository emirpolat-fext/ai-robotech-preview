// Builds the public preview site from this repository:
//
//   node tools/build-content.mjs [--out _site] [--root .] [--site-url https://…/]
//
//   site/                  the website itself (made from the Reflex code by share-site/build.mjs)
//   content/posts/         blog articles from the CMS (admin/), one JSON file each
//   content/deliverables/  public documents from the CMS
//   content/media/, content/documents/   pictures and files uploaded in the CMS
//   config/site.json       public address and newsletter sign-up service
//
// Only entries whose status is "published" reach the output, together with the files they use.
// Drafts, and pictures used only by drafts, are never copied. Needs Node 20 or newer, nothing else.
//
// Output (--out): the site, data/blog.json, data/deliverables.json, data/site.json, one page per
// article and language (<lang>/blog/<slug>/index.html, with the article's title, summary and picture in
// its HTML for LinkedIn and other link previews), 404.html, admin/ and email/.
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const LANGS = ["en", "de", "it", "et", "tr", "el"];
const LOCALES = { en: "en_GB", de: "de_AT", it: "it_IT", et: "et_EE", tr: "tr_TR", el: "el_GR" };
export const CATEGORIES = ["news", "events", "results", "press"];
const DEFAULT_COVER = { src: "blog/cover-default.png", width: 1200, height: 630 };
// Where uploads live in the repository, and where they are published.
const UPLOADS = { "content/media/": "media/", "content/documents/": "documents/" };

// ---------------------------------------------------------------- small helpers
export const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clean = (value) => (typeof value === "string" ? value.replace(/\u0000/g, "").trim() : "");
const isoDate = (value) => {
  const match = clean(String(value ?? "")).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : "";
};
const SLUG = /^[a-z0-9](?:[a-z0-9_~-]*[a-z0-9])?$/;   // what the editor makes from a title (ASCII)

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith("--")) out[argv[i].slice(2)] = argv[i + 1]?.startsWith("--") || argv[i + 1] === undefined ? true : argv[++i];
  }
  return out;
}

// The CMS keeps every language of an entry in one file: { "en": {...}, "de": {...}, ... }. Fields that are
// the same in every language (date, status, cover…) are stored with English only. Older or hand-made
// files may keep them at the top level instead; both work.
export function readEntry(raw) {
  const data = typeof raw === "string" ? JSON.parse(raw) : raw;
  const own = (lang) => (data && typeof data[lang] === "object" && !Array.isArray(data[lang]) ? data[lang] : null);
  const hasLocales = LANGS.some((lang) => own(lang));
  const shared = { ...data, ...(hasLocales ? own("en") ?? {} : {}) };
  for (const lang of LANGS) delete shared[lang];
  const text = {};
  for (const lang of LANGS) {
    const fields = hasLocales ? own(lang) : lang === "en" ? data : null;
    if (fields) text[lang] = fields;
  }
  return { shared, text };
}

// ---------------------------------------------------------------- files
function imageSize(file) {
  try {
    const b = readFileSync(file);
    if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let i = 2; i < b.length - 9;) {
        if (b[i] !== 0xff) { i += 1; continue; }
        const marker = b[i + 1];
        const length = b.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
        i += 2 + length;
      }
    }
    if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
      const kind = b.toString("ascii", 12, 16);
      if (kind === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
      if (kind === "VP8L") { const v = b.readUInt32LE(21); return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
      if (kind === "VP8X") return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
    }
  } catch { /* unknown format: no size */ }
  return { width: 0, height: 0 };
}
const fileSize = (bytes) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);
const MIME = { ".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".zip": "application/zip" };

// An upload as the CMS stores it ("/content/media/photo.jpg") -> its published address ("media/photo.jpg").
// Copies the file into the output. Anything else (other folders, "..", missing files) is refused.
function publishUpload(ctx, stored, warn) {
  const value = clean(stored).replace(/^\/+/, "");
  if (!value) return null;
  const normal = posix.normalize(value);
  const prefix = Object.keys(UPLOADS).find((p) => normal.startsWith(p));
  if (!prefix || normal.includes("..") || /[\\:]/.test(normal)) {
    warn(`not an uploaded file: ${stored}`);
    return null;
  }
  const source = join(ctx.root, normal);
  if (!existsSync(source) || !statSync(source).isFile()) {
    warn(`file not found: ${stored}`);
    return null;
  }
  const target = UPLOADS[prefix] + normal.slice(prefix.length);
  if (!ctx.copied.has(target)) {
    mkdirSync(dirname(join(ctx.out, target)), { recursive: true });
    copyFileSync(source, join(ctx.out, target));
    ctx.copied.add(target);
  }
  return { src: target, source };
}

// ---------------------------------------------------------------- Markdown -> HTML
// Small and strict: paragraphs, headings, lists, quotes, rules, code, links, pictures, bold, italics.
// All text is escaped. Only http(s) and mailto links and uploaded pictures are kept; raw HTML shows as text.
export function markdown(source, resolveImage = () => null) {
  const lines = String(source ?? "").replace(/\u0000/g, "").replace(/\r\n?/g, "\n").split("\n");
  const html = [];
  let i = 0;
  const isBlank = (line) => !line.trim();
  const listItem = /^\s{0,3}(?:([-*+])|(\d{1,9})[.)])\s+(.*)$/;
  const startsBlock = (line) => /^\s{0,3}(#{1,6}\s|>|```|(?:[-*_]\s*){3,}$)/.test(line) || listItem.test(line);

  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i += 1; continue; }
    let m;
    if ((m = line.match(/^\s{0,3}```(.*)$/))) {
      const code = [];
      i += 1;
      while (i < lines.length && !/^\s{0,3}```\s*$/.test(lines[i])) code.push(lines[i++]);
      i += 1;
      html.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    if ((m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/))) {
      // The article title is the page's h1, so headings in the text start at h2.
      const level = Math.min(4, Math.max(2, m[1].length));
      html.push(`<h${level}>${inline(m[2], resolveImage)}</h${level}>`);
      i += 1;
      continue;
    }
    if (/^\s{0,3}(?:[-*_]\s*){3,}$/.test(line)) { html.push("<hr>"); i += 1; continue; }
    if (/^\s{0,3}>/.test(line)) {
      const quoted = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) quoted.push(lines[i++].replace(/^\s{0,3}>\s?/, ""));
      html.push(`<blockquote>${markdown(quoted.join("\n"), resolveImage)}</blockquote>`);
      continue;
    }
    if ((m = line.match(listItem))) {
      const ordered = Boolean(m[2]);
      const items = [];
      while (i < lines.length) {
        const item = lines[i].match(listItem);
        if (item && Boolean(item[2]) === ordered) { items.push(item[3]); i += 1; continue; }
        if (!isBlank(lines[i]) && /^\s+\S/.test(lines[i]) && items.length) { items[items.length - 1] += `\n${lines[i].trim()}`; i += 1; continue; }
        break;
      }
      const tag = ordered ? "ol" : "ul";
      html.push(`<${tag}>${items.map((item) => `<li>${inline(item, resolveImage)}</li>`).join("")}</${tag}>`);
      continue;
    }
    const paragraph = [];
    while (i < lines.length && !isBlank(lines[i]) && (paragraph.length === 0 || !startsBlock(lines[i]))) paragraph.push(lines[i++]);
    const text = paragraph.join("\n");
    const picture = text.trim().match(/^!\[([^\]]*)\]\(\s*(\S+?)(?:\s+"([^"]*)")?\s*\)$/);
    const src = picture && resolveImage(picture[2]);
    if (src) {
      const caption = picture[3] ? `<figcaption>${escapeHtml(picture[3])}</figcaption>` : "";
      html.push(`<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(picture[1])}" loading="lazy">${caption}</figure>`);
    } else {
      html.push(`<p>${inline(text, resolveImage)}</p>`);
    }
  }
  return html.join("\n");
}

const safeLink = (url) => (/^(https?:\/\/|mailto:)/i.test(url.trim()) ? url.trim() : null);

function inline(text, resolveImage) {
  const kept = [];
  const keep = (htmlPart) => `\u0000${kept.push(htmlPart) - 1}\u0000`;
  let s = String(text);
  s = s.replace(/`([^`\n]+)`/g, (_, code) => keep(`<code>${escapeHtml(code)}</code>`));
  s = s.replace(/!\[([^\]]*)\]\(\s*(\S+?)(?:\s+"([^"]*)")?\s*\)/g, (whole, alt, url) => {
    const src = resolveImage(url);
    return src ? keep(`<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy">`) : keep(escapeHtml(alt));
  });
  s = s.replace(/\[([^\]]+)\]\(\s*(\S+?)(?:\s+"([^"]*)")?\s*\)/g, (whole, label, url) => {
    const href = safeLink(url);
    const inner = emphasis(escapeHtml(label));
    return keep(href ? `<a href="${escapeHtml(href)}"${/^https?:/i.test(href) ? ' rel="noopener"' : ""}>${inner}</a>` : inner);
  });
  s = s.replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/gi, (_, url) => keep(`<a href="${escapeHtml(url)}" rel="noopener">${escapeHtml(url)}</a>`));
  s = s.replace(/(?: {2,}|\\)\n/g, "\u0001");                    // hard line break
  s = emphasis(escapeHtml(s)).replace(/\n/g, " ").replace(/\u0001/g, "<br>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => kept[Number(n)]);
}

function emphasis(s) {
  return s
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<strong>$1</strong>")
    .replace(/__(?=\S)([\s\S]*?\S)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?![*\w])/g, "$1<em>$2</em>")
    .replace(/(^|[^_\w])_(?=\S)([^_]*?\S)_(?![_\w])/g, "$1<em>$2</em>");
}

// ---------------------------------------------------------------- entries
function readFolder(ctx, folder, make) {
  const dir = join(ctx.root, folder);
  if (!existsSync(dir)) return [];
  const items = [];
  for (const name of readdirSync(dir).sort()) {
    if (extname(name) !== ".json") continue;
    const id = name.slice(0, -5);
    const warn = (message) => ctx.warnings.push(`${folder}/${name}: ${message}`);
    let entry;
    try {
      entry = readEntry(readFileSync(join(dir, name), "utf8"));
    } catch (error) {
      warn(`not valid JSON, left out (${error.message})`);
      continue;
    }
    if (clean(entry.shared.status) !== "published") {
      ctx.drafts.push(`${folder}/${name}`);
      continue;
    }
    const item = make(id, entry, warn);
    if (item) items.push(item);
  }
  return items;
}

function makePost(ctx) {
  return (id, { shared, text }, warn) => {
    if (!SLUG.test(id)) return warn("the file name must be lowercase ASCII letters, digits and dashes; left out"), null;
    const date = isoDate(shared.date);
    if (!date) return warn("no valid date; left out"), null;
    if (!clean(text.en?.title) || !clean(text.en?.summary)) return warn("English title and summary are required; left out"), null;
    const image = (url) => {
      if (safeLink(url)) return /^https:\/\//i.test(url) ? url.trim() : null;
      const upload = publishUpload(ctx, url, warn);
      return upload ? ctx.siteUrl + upload.src : null;
    };
    let cover = null;
    if (clean(shared.cover)) {
      const upload = publishUpload(ctx, shared.cover, warn);
      if (upload) cover = { src: upload.src, ...imageSize(upload.source) };
    }
    const i18n = {};
    for (const lang of LANGS) {
      const t = text[lang];
      if (!t || !clean(t.title)) continue;
      i18n[lang] = {
        title: clean(t.title),
        summary: clean(t.summary) || clean(text.en.summary),
        alt: clean(t.cover_alt) || clean(text.en?.cover_alt),
        html: markdown(clean(t.body) ? t.body : text.en.body, image),
      };
    }
    const category = clean(shared.category);
    if (category && !CATEGORIES.includes(category)) warn(`unknown category "${category}"`);
    return {
      slug: id,
      date,
      category: CATEGORIES.includes(category) ? category : "",
      author: clean(shared.author),
      organisation: clean(shared.organisation),
      sample: shared.sample === true,   // made-up example for the preview: the site marks it as such
      cover,
      i18n,
    };
  };
}

function makeDeliverable(ctx) {
  return (id, { shared, text }, warn) => {
    if (!clean(text.en?.title)) return warn("English title is required; left out"), null;
    let file = null;
    if (clean(shared.file)) {
      const upload = publishUpload(ctx, shared.file, warn);
      if (upload) {
        const ext = extname(upload.source).toLowerCase();
        file = { src: upload.src, type: ext.slice(1).toUpperCase(), size: fileSize(statSync(upload.source).size), mime: MIME[ext] ?? "" };
      }
    }
    const url = safeLink(clean(shared.url) || "") ?? "";
    if (!file && !url) return warn("needs a file or a link; left out"), null;
    const i18n = {};
    for (const lang of LANGS) {
      const t = text[lang];
      if (t && clean(t.title)) i18n[lang] = { title: clean(t.title), description: clean(t.description) || clean(text.en.description) };
    }
    return { id, code: clean(shared.code), date: isoDate(shared.date), file, url, i18n };
  };
}

// ---------------------------------------------------------------- pages
function articlePage(template, ctx, post, lang) {
  const own = post.i18n[lang];
  const text = own ?? post.i18n.en;
  const textLang = own ? lang : "en";
  const url = `${ctx.siteUrl}${lang}/blog/${post.slug}/`;
  const cover = post.cover ?? DEFAULT_COVER;
  const alt = post.cover ? text.alt : "AI.ROBOTECH";
  const meta = [
    `<meta name="description" content="${escapeHtml(text.summary)}">`,
    `<link rel="canonical" href="${escapeHtml(url)}">`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:site_name" content="AI.ROBOTECH">`,
    `<meta property="og:locale" content="${LOCALES[textLang]}">`,
    `<meta property="og:title" content="${escapeHtml(text.title)}">`,
    `<meta property="og:description" content="${escapeHtml(text.summary)}">`,
    `<meta property="og:url" content="${escapeHtml(url)}">`,
    `<meta property="og:image" content="${escapeHtml(ctx.siteUrl + cover.src)}">`,
    ...(cover.width && cover.height ? [`<meta property="og:image:width" content="${cover.width}">`, `<meta property="og:image:height" content="${cover.height}">`] : []),
    ...(alt ? [`<meta property="og:image:alt" content="${escapeHtml(alt)}">`] : []),
    `<meta property="article:published_time" content="${post.date}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ].join("\n");
  return fillTemplate(template, { base: "../../../", lang: textLang, title: `AI.ROBOTECH | ${text.title}`, meta });
}

function fillTemplate(template, { base, lang, title, meta }) {
  const marker = /<!-- page meta:[^>]*-->\s*<meta name="description" content="[^"]*">/;
  if (!marker.test(template) || !template.includes("<title>AI.ROBOTECH</title>")) throw new Error("site/index.html has changed: the page meta marker or the title is missing");
  let html = template.replace(marker, () => meta).replace("<title>AI.ROBOTECH</title>", () => `<title>${escapeHtml(title)}</title>`);
  if (lang) html = html.replace(/<html lang="[^"]*">/, `<html lang="${lang}">`);
  // <base> first, so every relative address on the page (app.js, pictures, data) points to the site folder.
  if (base) html = html.replace(/<meta charset="utf-8">/, (charset) => `${charset}\n<base href="${escapeHtml(base)}">`);
  return html;
}

function siteMeta(ctx) {
  const description = "AI.ROBOTECH – a European partnership for safe autonomous robotics. Erasmus+ KA220-HED, 2026–2029.";
  return [
    `<meta name="description" content="${escapeHtml(description)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="AI.ROBOTECH">`,
    `<meta property="og:title" content="AI.ROBOTECH">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(ctx.siteUrl)}">`,
    `<meta property="og:image" content="${escapeHtml(ctx.siteUrl + DEFAULT_COVER.src)}">`,
    `<meta property="og:image:width" content="${DEFAULT_COVER.width}">`,
    `<meta property="og:image:height" content="${DEFAULT_COVER.height}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ].join("\n");
}

// ---------------------------------------------------------------- build
export function build({ root = ".", out = "_site", siteUrl } = {}) {
  root = resolve(root);
  out = resolve(root, out);
  const config = JSON.parse(readFileSync(join(root, "config", "site.json"), "utf8"));
  const ctx = {
    root,
    out,
    siteUrl: String(siteUrl || config.siteUrl).replace(/\/*$/, "/"),
    copied: new Set(),
    warnings: [],
    drafts: [],
  };
  if (!/^https?:\/\//.test(ctx.siteUrl)) throw new Error("config/site.json: siteUrl must be the full public address");

  rmSync(out, { recursive: true, force: true });
  cpSync(join(root, "site"), out, { recursive: true });
  for (const folder of ["admin", "email"]) if (existsSync(join(root, folder))) cpSync(join(root, folder), join(out, folder), { recursive: true });
  if (!existsSync(join(out, DEFAULT_COVER.src))) throw new Error(`site/${DEFAULT_COVER.src} is missing`);

  const posts = readFolder(ctx, "content/posts", makePost(ctx))
    .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
  const documents = readFolder(ctx, "content/deliverables", makeDeliverable(ctx))
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }) || b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

  mkdirSync(join(out, "data"), { recursive: true });
  const write = (path, value) => writeFileSync(join(out, path), typeof value === "string" ? value : `${JSON.stringify(value, null, 1)}\n`);
  write("data/blog.json", { posts });
  write("data/deliverables.json", { items: documents });
  write("data/site.json", { newsletter: { endpoint: clean(config.newsletter?.endpoint) } });

  const template = readFileSync(join(root, "site", "index.html"), "utf8");
  write("index.html", fillTemplate(template, { title: "AI.ROBOTECH", meta: siteMeta(ctx) }));
  // Any other address in the site folder (an old or mistyped article link): the site itself, which shows the
  // article or says it does not exist. <base> must be absolute here, because the address can be any depth.
  write("404.html", fillTemplate(template, { base: new URL(ctx.siteUrl).pathname, title: "AI.ROBOTECH", meta: siteMeta(ctx) }));
  for (const post of posts) {
    for (const lang of LANGS) {
      mkdirSync(join(out, lang, "blog", post.slug), { recursive: true });
      write(join(lang, "blog", post.slug, "index.html"), articlePage(template, ctx, post, lang));
    }
  }
  return { posts, documents, warnings: ctx.warnings, drafts: ctx.drafts, out };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = args(process.argv.slice(2));
  const here = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const result = build({ root: options.root ?? here, out: options.out ?? "_site", siteUrl: options["site-url"] });
  console.log(`Published: ${result.posts.length} article(s), ${result.documents.length} document(s) -> ${result.out}`);
  for (const post of result.posts) console.log(`  ${post.date}  ${post.slug}  [${Object.keys(post.i18n).join(", ")}]`);
  if (result.drafts.length) console.log(`Not published (drafts): ${result.drafts.join(", ")}`);
  for (const warning of result.warnings) console.log(`::warning::${warning}`);
}
