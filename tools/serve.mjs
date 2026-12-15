// Local test server that behaves like GitHub Pages for this project:
//
//   node tools/build-content.mjs --site-url http://localhost:3300/ai-robotech-preview/
//   node tools/serve.mjs            -> http://localhost:3300/ai-robotech-preview/
//
// Serves _site/ under the project path, opens index.html in folders, adds the missing "/" to folder
// addresses (301) and answers unknown addresses with 404.html and status 404, as GitHub Pages does.
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "_site");
const BASE = "/ai-robotech-preview/";
const PORT = Number(process.env.PORT || 3300);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".json": "application/json", ".mp4": "video/mp4", ".txt": "text/plain", ".yml": "text/yaml", ".pdf": "application/pdf" };

function send(res, file, status = 200, req) {
  const size = statSync(file).size;
  const type = { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "accept-ranges": "bytes", "cache-control": "max-age=600" };
  const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  if (range && status === 200) {
    const start = Number(range[1]);
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    res.writeHead(206, { ...type, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
    return createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(status, { ...type, "content-length": size });
  if (req.method === "HEAD") return res.end();
  return createReadStream(file).pipe(res);
}

createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const path = decodeURIComponent(url.pathname);
  if (path === "/" || path === BASE.slice(0, -1)) return res.writeHead(301, { location: BASE }).end();
  if (!path.startsWith(BASE)) return res.writeHead(404).end("not found");
  const file = normalize(join(SITE, path.slice(BASE.length)));
  if (file !== SITE && !file.startsWith(SITE + sep)) return res.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!path.endsWith("/")) return res.writeHead(301, { location: `${path}/${url.search}` }).end();
    if (existsSync(join(file, "index.html"))) return send(res, join(file, "index.html"), 200, req);
  } else if (existsSync(file)) {
    return send(res, file, 200, req);
  }
  const missing = join(SITE, "404.html");
  return existsSync(missing) ? send(res, missing, 404, req) : res.writeHead(404).end("not found");
}).listen(PORT, "127.0.0.1", () => console.log(`http://localhost:${PORT}${BASE}`));
