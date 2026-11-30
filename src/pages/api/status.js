import { getStatusSnapshot } from "../../lib/server/db.mjs";

export const prerender = false;

export async function GET() {
  return Response.json(await getStatusSnapshot(), {
    headers: { "Cache-Control": "no-store" },
  });
}
