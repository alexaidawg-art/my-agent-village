import type { IncomingMessage, ServerResponse } from "node:http";
import { handleVillageApi } from "./village";
import { redactSecrets } from "../src/shared/openrouter";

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

async function nodeToRequest(req: IncomingMessage): Promise<Request> {
  const host = req.headers.host || "village.local";
  const url = `https://${host}${req.url || "/"}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(", "));
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const method = req.method || "GET";
  return new Request(url, {
    method,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks),
  });
}

function absoluteRequest(request: Request): Request {
  if (/^https?:\/\//i.test(request.url)) return request;
  return new Request(new URL(request.url, "https://village.local"), request);
}

export async function handleApiRequest(input: Request | IncomingMessage, res?: ServerResponse): Promise<Response | void> {
  try {
    const request = isWebRequest(input) ? absoluteRequest(input) : await nodeToRequest(input);
    const response = await handleVillageApi(request);
    if (!res) return response;
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Server error";
    const response = jsonError(500, message);
    if (!res) return response;
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: redactSecrets(message) }));
    }
  }
}

export async function GET(request: Request): Promise<Response> {
  return (await handleApiRequest(request)) as Response;
}

export async function POST(request: Request): Promise<Response> {
  return (await handleApiRequest(request)) as Response;
}

export default async function handler(req: IncomingMessage | Request, res?: ServerResponse): Promise<Response | void> {
  return handleApiRequest(req, res);
}
