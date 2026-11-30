import { checkDatabaseConnection } from "../../../lib/server/db.mjs";

export const prerender = false;

export async function GET() {
  try {
    await checkDatabaseConnection();
    return Response.json({ status: "ok" }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[Health] Dashboard-Datenbank ist nicht erreichbar:", error);
    return Response.json(
      { status: "unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
