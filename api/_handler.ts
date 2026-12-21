import { handleVillageApi } from "../server/village";
import { redactSecrets } from "../src/shared/openrouter";

async function run(request: Request): Promise<Response> {
  try {
    return await handleVillageApi(request);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Server error";
    return new Response(JSON.stringify({ error: redactSecrets(message) }), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, no-store",
      },
    });
  }
}

export async function GET(request: Request): Promise<Response> {
  return run(request);
}

export async function POST(request: Request): Promise<Response> {
  return run(request);
}
