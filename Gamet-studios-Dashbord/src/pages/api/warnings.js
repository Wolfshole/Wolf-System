import prisma from "@/lib/prisma.js";

function isAuthorised(request) {
  const expectedKey = import.meta.env.BOT_API_KEY;
  return Boolean(expectedKey) && request.headers.get("x-bot-api-key") === expectedKey;
}

export async function GET({ request, url }) {
  if (!isAuthorised(request)) {
    return new Response(JSON.stringify({ error: "Nicht autorisiert" }), { status: 401 });
  }

  const guildId = url.searchParams.get("guildId");
  const userId = url.searchParams.get("userId");
  const requestedLimit = Number(url.searchParams.get("limit") || 10);
  const take = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 25) : 10;

  if (!guildId) {
    return new Response(JSON.stringify({ error: "guildId ist erforderlich" }), { status: 400 });
  }

  try {
    const warnings = await prisma.warning.findMany({
      where: { guildId, ...(userId ? { userId } : {}) },
      orderBy: { createdAt: "desc" },
      take,
    });
    return new Response(JSON.stringify({ warnings }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Warnings API Fehler:", error);
    return new Response(JSON.stringify({ error: "Abrufen fehlgeschlagen" }), { status: 500 });
  }
}

export async function POST({ request }) {
  if (!isAuthorised(request)) {
    return new Response(JSON.stringify({ error: "Nicht autorisiert" }), { status: 401 });
  }

  try {
    const { guildId, userId, moderatorId, reason } = await request.json();

    if (![guildId, userId, moderatorId, reason].every((value) => typeof value === "string" && value.trim())) {
      return new Response(JSON.stringify({ error: "guildId, userId, moderatorId und reason sind erforderlich" }), { status: 400 });
    }

    await prisma.guildSettings.upsert({
      where: { guildId }, update: {}, create: { guildId },
    });
    const warning = await prisma.warning.create({
      data: { guildId, userId, moderatorId, reason },
    });

    return new Response(JSON.stringify({ success: true, warning }), {
      status: 201, headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Warnings API Fehler:", error);
    return new Response(JSON.stringify({ error: "Speichern fehlgeschlagen" }), { status: 500 });
  }
}
