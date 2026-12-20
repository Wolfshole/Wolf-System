import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { getSession } from "./db.mjs";

export const SESSION_COOKIE = "wolf_session";
export const STATE_COOKIE = "wolf_oauth_state";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function createOpaqueToken() {
  return randomBytes(32).toString("hex");
}

export function readCookie(request, name) {
  const cookieHeader = request.headers.get("cookie") || "";
  const cookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));

  return cookie ? cookie.slice(name.length + 1) : null;
}

export function cookieHeader(name, value, maxAge) {
  const secure =
    process.env.NODE_ENV === "production" ||
    (process.env.DISCORD_REDIRECT_URI || "").startsWith("https://");
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

export function clearCookieHeader(name) {
  return cookieHeader(name, "", 0);
}

export async function readDashboardSession(request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return getSession(sha256(token));
}

export function hasManageGuildPermission(guild) {
  if (guild.owner) return true;
  const permissions = BigInt(guild.permissions || "0");
  return (permissions & (1n << 3n)) !== 0n || (permissions & (1n << 5n)) !== 0n;
}

export function safeStateMatches(cookieState, queryState) {
  if (
    !cookieState ||
    !queryState ||
    !/^[a-f0-9]{64}$/.test(cookieState) ||
    !/^[a-f0-9]{64}$/.test(queryState)
  ) {
    return false;
  }
  return timingSafeEqual(Buffer.from(cookieState), Buffer.from(queryState));
}

export function dashboardSessionHash(request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return sha256(token);
}

export function getDiscordConfiguration() {
  const clientId = process.env.DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  const redirectUri =
    process.env.DISCORD_REDIRECT_URI || "http://localhost:4321/api/auth/callback";

  if (!clientId || !clientSecret) {
    throw new Error(
      "DISCORD_CLIENT_ID und DISCORD_CLIENT_SECRET müssen in der .env gesetzt sein.",
    );
  }

  return { clientId, clientSecret, redirectUri };
}

function getOAuthTokenEncryptionKey() {
  const { clientSecret } = getDiscordConfiguration();
  return createHmac("sha256", clientSecret)
    .update("wolf-dashboard-discord-oauth-tokens-v1")
    .digest();
}

export function encryptOAuthTokens(tokens) {
  if (
    typeof tokens.accessToken !== "string" ||
    typeof tokens.refreshToken !== "string" ||
    !Number.isSafeInteger(tokens.accessTokenExpiresAt)
  ) {
    throw new Error("Ungültige Discord-OAuth-Tokens.");
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getOAuthTokenEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(tokens), "utf8"),
    cipher.final(),
  ]);
  return [
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptOAuthTokens(encryptedTokens) {
  if (typeof encryptedTokens !== "string") {
    throw new Error("Discord-OAuth-Tokens fehlen.");
  }
  const [encodedIv, encodedTag, encodedData, extra] = encryptedTokens.split(".");
  if (!encodedIv || !encodedTag || !encodedData || extra !== undefined) {
    throw new Error("Gespeicherte Discord-OAuth-Tokens sind ungültig.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    getOAuthTokenEncryptionKey(),
    Buffer.from(encodedIv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(encodedData, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  const tokens = JSON.parse(plaintext);
  if (
    typeof tokens.accessToken !== "string" ||
    typeof tokens.refreshToken !== "string" ||
    !Number.isSafeInteger(tokens.accessTokenExpiresAt)
  ) {
    throw new Error("Gespeicherte Discord-OAuth-Tokens sind unvollständig.");
  }
  return tokens;
}

export function createDiscordAuthorizeUrl({ clientId, redirectUri, state, scope, extra = {} }) {
  const url = new URL("https://discord.com/oauth2/authorize");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope,
    state,
    ...extra,
  }).toString();
  return url.toString();
}

export async function exchangeDiscordCode(code) {
  const { clientId, clientSecret, redirectUri } = getDiscordConfiguration();
  const response = await fetch("https://discord.com/api/v10/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    }),
  });

  if (!response.ok) {
    throw new Error(`Discord OAuth-Tokenaustausch fehlgeschlagen (HTTP ${response.status}).`);
  }

  return response.json();
}

export async function refreshDiscordToken(refreshToken) {
  const { clientId, clientSecret } = getDiscordConfiguration();
  const response = await fetch("https://discord.com/api/v10/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });

  if (!response.ok) {
    const error = new Error(`Discord-OAuth-Token konnte nicht erneuert werden (HTTP ${response.status}).`);
    error.status = response.status;
    throw error;
  }

  const token = await response.json();
  if (
    typeof token.access_token !== "string" ||
    typeof token.refresh_token !== "string" ||
    !Number.isFinite(Number(token.expires_in))
  ) {
    throw new Error("Discord hat unvollständige OAuth-Erneuerungsdaten zurückgegeben.");
  }
  return token;
}

export async function fetchDiscordUser(accessToken) {
  const response = await fetch("https://discord.com/api/v10/users/@me", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new Error(`Discord-Nutzerprofil konnte nicht geladen werden (HTTP ${response.status}).`);
  }
  return response.json();
}

export async function fetchManageableGuilds(accessToken) {
  const response = await fetch("https://discord.com/api/v10/users/@me/guilds", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    const error = new Error(`Discord-Server konnten nicht geladen werden (HTTP ${response.status}).`);
    error.status = response.status;
    throw error;
  }

  const guilds = await response.json();
  return guilds.filter(hasManageGuildPermission).map((guild) => ({
    id: guild.id,
    name: guild.name,
    icon: guild.icon,
    owner: Boolean(guild.owner),
    permissions: guild.permissions,
  }));
}

export async function fetchBotGuildChannels(guildId) {
  const token = process.env.TOKEN;
  if (!token) throw new Error("TOKEN fehlt in der .env.");

  const response = await fetch(
    `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/channels`,
    { headers: { Authorization: `Bot ${token}` } },
  );
  if (!response.ok) {
    throw new Error(`Discord-Kanäle konnten nicht geladen werden (HTTP ${response.status}).`);
  }

  const channels = await response.json();
  return channels
    .filter((channel) => channel.type === 0 || channel.type === 4 || channel.type === 5)
    .map(({ id, name, type, topic }) => ({ id, name, type, topic: topic || "" }));
}

export async function fetchBotVoiceChannels(guildId) {
  const token = process.env.TOKEN;
  if (!token) throw new Error("TOKEN fehlt in der .env.");

  const response = await fetch(
    `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/channels`,
    { headers: { Authorization: `Bot ${token}` } },
  );
  if (!response.ok) {
    throw new Error(`Discord-Kanäle konnten nicht geladen werden (HTTP ${response.status}).`);
  }
  return (await response.json())
    .filter((channel) => channel.type === 2 || channel.type === 13)
    .map(({ id, name, type }) => ({ id, name, type }));
}

export async function fetchBotTextChannels(guildId) {
  return (await fetchBotGuildChannels(guildId))
    .filter((channel) => channel.type === 0 || channel.type === 5);
}

export async function fetchBotGuildMember(guildId, userId) {
  const token = process.env.TOKEN;
  if (!token) throw new Error("TOKEN fehlt in der .env.");

  const response = await fetch(
    `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`,
    { headers: { Authorization: `Bot ${token}` } },
  );
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Discord-Mitglied konnte nicht geladen werden (HTTP ${response.status}).`);
  }
  const member = await response.json();
  return {
    userId: member.user.id,
    username: member.user.global_name || member.user.username,
    avatar: member.user.avatar || null,
    roles: member.roles,
  };
}

export async function setBotGuildMemberRank(guildId, userId, rankRoleIds, selectedRankRoleId) {
  const member = await fetchBotGuildMember(guildId, userId);
  if (!member) return false;
  const retainedRoles = member.roles.filter((roleId) => !rankRoleIds.includes(roleId));
  if (selectedRankRoleId) retainedRoles.push(selectedRankRoleId);

  return setBotGuildMemberRoles(guildId, userId, retainedRoles);
}

export async function kickBotGuildMember(guildId, userId, reason = "") {
  const token = process.env.TOKEN;
  if (!token) throw new Error("TOKEN fehlt in der .env.");
  const url = new URL(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`);
  const response = await fetch(url, {
    method: "DELETE",
    headers: {
      Authorization: `Bot ${token}`,
      "X-Audit-Log-Reason": encodeURIComponent(reason.slice(0, 400) || "Vom Team-Dashboard entfernt"),
    },
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`Discord hat das Entfernen des Mitglieds abgelehnt (HTTP ${response.status}).`);
  return true;
}

export async function applyBotGuildTimeout(guildId, userId, durationMs, reason = "") {
  const token = process.env.TOKEN;
  if (!token) throw new Error("TOKEN fehlt in der .env.");
  const response = await fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json", "X-Audit-Log-Reason": encodeURIComponent(reason.slice(0, 400)) },
    body: JSON.stringify({ communication_disabled_until: new Date(Date.now() + durationMs).toISOString() }),
  });
  if (!response.ok) throw new Error(`Discord hat das Timeout abgelehnt (HTTP ${response.status}).`);
  return true;
}

export async function banBotGuildMember(guildId, userId, reason = "") {
  const token = process.env.TOKEN;
  if (!token) throw new Error("TOKEN fehlt in der .env.");
  const response = await fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/bans/${encodeURIComponent(userId)}`, {
    method: "PUT",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json", "X-Audit-Log-Reason": encodeURIComponent(reason.slice(0, 400)) },
    body: JSON.stringify({ delete_message_seconds: 0 }),
  });
  if (!response.ok) throw new Error(`Discord hat den Bann abgelehnt (HTTP ${response.status}).`);
  return true;
}

export async function setBotGuildMemberRoles(guildId, userId, roleIds) {
  const token = process.env.TOKEN;
  if (!token) throw new Error("TOKEN fehlt in der .env.");
  const response = await fetch(
    `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ roles: [...new Set(roleIds)] }),
    },
  );
  if (response.status === 404) return false;
  if (!response.ok) {
    throw new Error(`Discord-Rollen konnten nicht geändert werden (HTTP ${response.status}).`);
  }
  return true;
}

export async function fetchBotGuildMembers(guildId) {
  const token = process.env.TOKEN;
  if (!token) throw new Error("TOKEN fehlt in der .env.");

  const members = [];
  let after = "";
  while (true) {
    const url = new URL(
      `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members`,
    );
    url.searchParams.set("limit", "1000");
    if (after) url.searchParams.set("after", after);
    const response = await fetch(url, {
      headers: { Authorization: `Bot ${token}` },
    });
    if (!response.ok) {
      throw new Error(`Discord-Teammitglieder konnten nicht geladen werden (HTTP ${response.status}).`);
    }

    const page = await response.json();
    members.push(...page.map((member) => ({
      userId: member.user.id,
      username: member.user.global_name || member.user.username,
      nickname: member.nick || member.user.username,
      avatar: member.user.avatar || null,
      roles: member.roles,
      joinedAt: member.joined_at || null,
    })));
    if (page.length < 1000) return members;
    after = page[page.length - 1].user.id;
  }
}

export async function fetchBotRoles(guildId) {
  const token = process.env.TOKEN;
  if (!token) throw new Error("TOKEN fehlt in der .env.");

  const response = await fetch(
    `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/roles`,
    { headers: { Authorization: `Bot ${token}` } },
  );
  if (!response.ok) {
    throw new Error(`Discord-Rollen konnten nicht geladen werden (HTTP ${response.status}).`);
  }

  const roles = await response.json();
  return roles
    .filter((role) => role.id !== guildId && !role.managed)
    .map(({ id, name, position, permissions }) => ({ id, name, position, permissions }))
    .sort((left, right) => right.position - left.position);
}
