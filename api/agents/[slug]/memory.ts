import { GET as handleGet, POST as handlePost, default as handleNode } from "../../../server/api-entry.js";

export async function GET(request: Request): Promise<Response> {
  return handleGet(request);
}

export async function POST(request: Request): Promise<Response> {
  return handlePost(request);
}

export default handleNode;
