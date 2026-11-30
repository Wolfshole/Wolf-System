import {
  decryptOAuthTokens,
  encryptOAuthTokens,
  fetchManageableGuilds,
  refreshDiscordToken,
} from "./auth.mjs";
import {
  getSessionOAuthTokens,
  updateSessionGuilds,
  updateSessionOAuthTokens,
} from "./db.mjs";

const GUILD_LIST_SYNC_INTERVAL_MS = 60_000;
const inFlightSyncs = new Map();

function guildListsMatch(left, right) {
  const normalize = (guilds) => guilds
    .map(({ id, name, icon, owner, permissions }) => ({
      id,
      name,
      icon,
      owner,
      permissions,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

async function syncGuildList(session) {
  const now = Date.now();
  if (now - session.guildsSyncedAt < GUILD_LIST_SYNC_INTERVAL_MS) {
    return { changed: false };
  }

  const encryptedOAuthTokens = await getSessionOAuthTokens(session.sessionHash);
  if (!encryptedOAuthTokens) {
    return { requiresLogin: true };
  }

  let tokens;
  try {
    tokens = decryptOAuthTokens(encryptedOAuthTokens);
  } catch (error) {
    console.error("[Dashboard] Gespeicherte Discord-OAuth-Tokens konnten nicht entschlüsselt werden:", error.message);
    return { requiresLogin: true };
  }
  if (tokens.accessTokenExpiresAt <= now + 60_000) {
    const refreshedToken = await refreshDiscordToken(tokens.refreshToken);
    tokens = {
      accessToken: refreshedToken.access_token,
      refreshToken: refreshedToken.refresh_token,
      accessTokenExpiresAt: now + Number(refreshedToken.expires_in) * 1000,
    };
    await updateSessionOAuthTokens(session.sessionHash, encryptOAuthTokens(tokens));
  }

  const guilds = await fetchManageableGuilds(tokens.accessToken);
  const changed = !guildListsMatch(session.guilds, guilds);
  await updateSessionGuilds(session.sessionHash, guilds, Date.now());
  return { changed };
}

export function syncManageableGuilds(session) {
  let syncPromise = inFlightSyncs.get(session.sessionHash);
  if (!syncPromise) {
    syncPromise = syncGuildList(session);
    inFlightSyncs.set(session.sessionHash, syncPromise);
  }

  return syncPromise.finally(() => {
    if (inFlightSyncs.get(session.sessionHash) === syncPromise) {
      inFlightSyncs.delete(session.sessionHash);
    }
  });
}
