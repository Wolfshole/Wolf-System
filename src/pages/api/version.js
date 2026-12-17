import { APP_VERSION } from "../../lib/version.mjs";

export const prerender = false;

export async function GET() {
  return Response.json({ version: APP_VERSION }, {
    headers: { "Cache-Control": "no-store" },
  });
}
