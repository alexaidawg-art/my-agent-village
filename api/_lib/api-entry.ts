import type { IncomingMessage, ServerResponse } from "node:http";
import { handleVillageApi } from "./village.js";
import { redactSecrets } from "../../src/shared/openrouter.js";

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: redactSecrets(message) }), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
    },
  });
}

function isWebRequest(value: unknown): value is Request {
  return Boolean(value && typeof value === "object" && "headers" in value && typeof (value as Request).text === "function");
}

async function nodeToRequest(req: IncomingMessage & { body?: unknown }): Promise<Request> {
  const host = req.headers.host || "village.local";
  const url = `https://${host}${req.url || "/"}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(", "));
  }
  const method = req.method || "GET";
  let body: Buffer | undefined;
  if (method !== "GET" && method !== "HEAD") {
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === "string") body = Buffer.from(req.body);
      else if (Buffer.isBuffer(req.body)) body = req.body;
      else body = Buffer.from(JSON.stringify(req.body));
      if (!headers.has("content-type")) headers.set("content-type", "application/json");
    } else {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      body = chunks.length ? Buffer.concat(chunks) : undefined;
    }
  }
  return new Request(url, { method, headers, body: body ? new Uint8Array(body) : undefined });
}

function isNodeResponse(value: unknown): value is ServerResponse {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as ServerResponse).setHeader === "function" &&
      typeof (value as ServerResponse).end === "function",
  );
}

function writeNodeResponse(res: ServerResponse, status: number, body: string): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "private, no-store");
  res.end(body);
}

function absoluteRequest(request: Request): Request {
  if (/^https?:\/\//i.test(request.url)) return request;
  return new Request(new URL(request.url, "https://village.local"), request);
}

export async function handleApiRequest(input: Request | IncomingMessage, res?: ServerResponse): Promise<Response | void> {
  const nodeRes = isNodeResponse(res) ? res : undefined;
  try {
    const request = isWebRequest(input) ? absoluteRequest(input) : await nodeToRequest(input);
    const response = await handleVillageApi(request);
    if (!nodeRes) return response;
    writeNodeResponse(nodeRes, response.status, await response.text());
  } catch (err) {
    const message = err instanceof Error ? err.message : "Server error";
    const response = jsonError(500, message);
    if (!nodeRes) return response;
    if (!nodeRes.headersSent) writeNodeResponse(nodeRes, 500, JSON.stringify({ error: redactSecrets(message) }));
  }
}

export async function GET(request: Request | IncomingMessage, res?: ServerResponse): Promise<Response | void> {
  return handleApiRequest(request, res);
}

export async function POST(request: Request | IncomingMessage, res?: ServerResponse): Promise<Response | void> {
  return handleApiRequest(request, res);
}

export default async function handler(req: IncomingMessage | Request, res?: ServerResponse): Promise<Response | void> {
  return handleApiRequest(req, res);
}
