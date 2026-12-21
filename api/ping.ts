export function GET(): Response {
  return Response.json({ ok: true, service: "village" }, { headers: { "Cache-Control": "private, no-store" } });
}

export function POST(): Response {
  return GET();
}
