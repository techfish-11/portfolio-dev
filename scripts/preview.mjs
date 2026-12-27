// 本番のファイルには触れずに .preview/ へ生成し、ローカルで確認するためのサーバー。
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { build, ROOT } from "./build-blog.mjs";

const out = join(ROOT, ".preview");
const port = Number(process.env.PORT) || 4321;
const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".xml": "application/xml", ".txt": "text/plain", ".ico": "image/x-icon",
  ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml",
};

await build({ out, sample: process.argv.includes("--sample") });

createServer(async (req, res) => {
  try {
    let path = normalize(decodeURIComponent(new URL(req.url, "http://localhost").pathname));
    if (/[\\/]\./.test(path)) throw new Error("hidden file");
    if (!extname(path) && !/[\\/]$/.test(path)) {
      res.writeHead(301, { Location: `${req.url}/` }).end();
      return;
    }
    if (!extname(path)) path = join(path, "index.html");
    // 生成物を優先し、なければリポジトリのファイルを返す
    const body = await readFile(join(out, path)).catch(() => readFile(join(ROOT, path)));
    res.writeHead(200, {
      "Content-Type": types[extname(path)] ?? "application/octet-stream",
      "Cache-Control": /[\\/]images[\\/]/.test(path) ? "max-age=3600" : "no-cache",
    }).end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("404 Not Found");
  }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}/blog/`));
