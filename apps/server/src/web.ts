import type { ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";

const root = new URL("../../web/dist/", import.meta.url);
const mime: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript",
  css: "text/css",
  woff2: "font/woff2",
  woff: "font/woff",
  png: "image/png",
};
export async function web(path: string, res: ServerResponse) {
  const file = path === "/" ? "index.html" : path.slice(1);
  if (file !== "index.html" && !/^assets\/[\w.-]+\.(?:js|css|woff2?|png)$/.test(file)) return false;
  try {
    const bytes = await readFile(new URL(file, root));
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader("Content-Type", mime[file.split(".").at(-1)!]);
    res.setHeader(
      "Cache-Control",
      file === "index.html" ? "no-cache" : "public, max-age=31536000, immutable",
    );
    res.end(bytes);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
