function payload(): string {
  return JSON.stringify({ ok: true, service: "village" });
}

function send(res?: { statusCode?: number; setHeader?: (name: string, value: string) => void; end?: (body: string) => void }): Response | void {
  const body = payload();
  if (res && typeof res.end === "function" && typeof res.setHeader === "function") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "private, no-store");
    res.end(body);
    return;
  }
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
  });
}

export function GET(_request?: unknown, res?: { statusCode?: number; setHeader?: (name: string, value: string) => void; end?: (body: string) => void }): Response | void {
  return send(res);
}

export function POST(_request?: unknown, res?: { statusCode?: number; setHeader?: (name: string, value: string) => void; end?: (body: string) => void }): Response | void {
  return send(res);
}

export default function handler(_req: unknown, res?: { statusCode?: number; setHeader?: (name: string, value: string) => void; end?: (body: string) => void }): Response | void {
  return send(res);
}
