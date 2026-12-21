import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import { resolveContainedPath } from "../src/shared/agentsafe.js";
import { handleVillageApi } from "./village.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST_DIR = path.resolve(ROOT, "dist");
const PORT = Number(process.env.PORT || 5173);
const isProd = process.env.NODE_ENV === "production";

async function toWebRequest(req: http.IncomingMessage): Promise<Request> {
  const host = req.headers.host || `127.0.0.1:${PORT}`;
  const url = `http://${host}${req.url || "/"}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(", "));
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const method = req.method || "GET";
  return new Request(url, {
    method,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : body,
  });
}

async function writeWebResponse(res: http.ServerResponse, response: Response): Promise<void> {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  res.writeHead(response.status, headers);
  res.end(Buffer.from(await response.arrayBuffer()));
}

async function main(): Promise<void> {
  const vite = isProd
    ? null
    : await createViteServer({
        root: ROOT,
        server: { middlewareMode: true },
        appType: "spa",
      });

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || "/").split("?")[0] || "/";
    if (urlPath.startsWith("/api/")) {
      try {
        const response = await handleVillageApi(await toWebRequest(req));
        await writeWebResponse(res, response);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Server error";
        res.writeHead(500, { "Content-Type": "application/json", "Cache-Control": "private, no-store" });
        res.end(JSON.stringify({ error: message }));
      }
      return;
    }
    if (vite) {
      vite.middlewares(req, res, () => {
        res.statusCode = 404;
        res.end("Not found");
      });
      return;
    }
    let decoded = "/";
    try {
      decoded = decodeURIComponent(urlPath);
    } catch {
      res.statusCode = 400;
      res.end("Bad request");
      return;
    }
    const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
    let file = resolveContainedPath(DIST_DIR, relative);
    if (!file) {
      res.statusCode = 403;
      res.end("Forbidden");
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (relative.startsWith("api/")) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Not found" }));
        return;
      }
      file = resolveContainedPath(DIST_DIR, "index.html");
    }
    if (!file) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    const ext = path.extname(file);
    const types: Record<string, string> = {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
      ".svg": "image/svg+xml",
      ".json": "application/json",
    };
    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`My Agent Village running at http://127.0.0.1:${PORT}`);
  });
}

main();
