import prisma from '@/lib/prisma.js';

function isBotAuthorised(request) {
  const expectedKey = import.meta.env.BOT_API_KEY;
  return Boolean(expectedKey) && request.headers.get('x-bot-api-key') === expectedKey;
}

export async function GET({ params, request, cookies }) {
  const { guildId } = params;
  const userCookie = cookies.get('discord_user')?.value;

  if (!userCookie && !isBotAuthorised(request)) {
    return new Response(JSON.stringify({ error: 'Nicht eingeloggt' }), { status: 401 });
  }

  try {
    const settings = await prisma.guildSettings.findUnique({
      where: { guildId: guildId }
    });

    return new Response(JSON.stringify({
      guildId,
      prefix: settings?.prefix || '!',
      welcomeChannel: settings?.welcomeChannel || null,
      welcomeMessage: settings?.welcomeMessage || null,
      leaveChannel: settings?.leaveChannel || null,
      leaveMessage: settings?.leaveMessage || null,
      moderation: settings?.moderation ?? true,
      fun: settings?.fun ?? true,
      welcome: settings?.welcome ?? false,
      antispam: settings?.antispam ?? false,
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });

  } catch (error) {
    console.error(error);
    return new Response(JSON.stringify({ error: 'Datenbankfehler' }), { status: 500 });
  }
}

export async function POST({ params, request, cookies }) {
  const { guildId } = params;
  const userCookie = cookies.get('discord_user')?.value;

  if (!userCookie) {
    return new Response(JSON.stringify({ error: 'Nicht eingeloggt' }), { status: 401 });
  }

  try {
    const body = await request.json();

    const settings = await prisma.guildSettings.upsert({
      where: { guildId },
      update: {
        prefix: body.prefix || '!',
        welcomeChannel: body.welcomeChannel,
        welcomeMessage: body.welcomeMessage,
        leaveChannel: body.leaveChannel,
        leaveMessage: body.leaveMessage,
      },
      create: {
        guildId,
        prefix: body.prefix || '!',
        welcomeChannel: body.welcomeChannel,
        welcomeMessage: body.welcomeMessage,
        leaveChannel: body.leaveChannel,
        leaveMessage: body.leaveMessage,
      }
    });

    return new Response(JSON.stringify({ success: true, settings }), { 
      status: 200,
      headers: { "Content-Type": "application/json" }
    });

  } catch (error) {
    console.error(error);
    return new Response(JSON.stringify({ error: 'Speichern fehlgeschlagen' }), { status: 500 });
  }
}
