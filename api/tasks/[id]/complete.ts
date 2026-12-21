import type { IncomingMessage, ServerResponse } from "node:http";
import { handleApiRequest } from "../../_lib/api-entry.js";

export async function GET(request: Request | IncomingMessage, res?: ServerResponse): Promise<Response | void> {
  return handleApiRequest(request, res);
}

export async function POST(request: Request | IncomingMessage, res?: ServerResponse): Promise<Response | void> {
  return handleApiRequest(request, res);
}

export default handleApiRequest;
