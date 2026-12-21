import { handleVillageApi } from "../server/village";

export async function GET(request: Request): Promise<Response> {
  return handleVillageApi(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleVillageApi(request);
}
