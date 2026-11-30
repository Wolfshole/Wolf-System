import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const testDirectory = mkdtempSync(join(tmpdir(), "wolf-dashboard-test-"));
process.env.WOLF_DATABASE_PATH = join(testDirectory, "test.sqlite");

const databaseModule = await import("../src/lib/server/db.mjs");
const authModule = await import("../src/lib/server/auth.mjs");
const { filterBotGuildsForSession } = await import("../src/lib/server/bot-guilds.mjs");

after(() => {
  databaseModule.database.close();
  rmSync(testDirectory, { recursive: true, force: true });
});

test("per-guild welcome and leave settings are saved and read back", async () => {
  await databaseModule.saveGuildSettings("12345678901234567", {
    welcome_enabled: true,
    welcome_channel_id: "22345678901234567",
    welcome_message: "Welcome {user} to {server}",
    leave_enabled: false,
    leave_channel_id: null,
    leave_message: "Goodbye {user}",
  });

  assert.deepEqual(await databaseModule.getGuildSettings("12345678901234567"), {
    welcome_enabled: true,
    welcome_channel_id: "22345678901234567",
    welcome_message: "Welcome {user} to {server}",
    leave_enabled: false,
    leave_channel_id: null,
    leave_message: "Goodbye {user}",
    log_channel_id: null,
    modules: {},
  });
});

test("logging channel persists independently from welcome and leave settings", async () => {
  await databaseModule.saveGuildLogChannel("14345678901234567", "24345678901234567");
  await databaseModule.saveGuildSettings("14345678901234567", {
    welcome_enabled: true,
    welcome_channel_id: "34345678901234567",
    welcome_message: "Welcome {user}",
    leave_enabled: false,
    leave_channel_id: null,
    leave_message: "Goodbye {user}",
  });

  assert.equal(
    (await databaseModule.getGuildSettings("14345678901234567")).log_channel_id,
    "24345678901234567",
  );
});

test("ticket settings persist independently for each guild", async () => {
  const firstGuild = "15345678901234567";
  const secondGuild = "16345678901234567";
  const firstSettings = {
    category_id: "25345678901234567",
    support_role_id: "35345678901234567",
    panel_channel_id: "45345678901234567",
  };

  await databaseModule.saveGuildTicketSettings(firstGuild, firstSettings);
  await databaseModule.saveGuildTicketSettings(firstGuild, {
    ...firstSettings,
    panel_channel_id: "55345678901234567",
  });

  assert.deepEqual(await databaseModule.getGuildTicketSettings(firstGuild), {
    ...firstSettings,
    panel_channel_id: "55345678901234567",
  });
  assert.deepEqual(await databaseModule.getGuildTicketSettings(secondGuild), {
    category_id: null,
    support_role_id: null,
    panel_channel_id: null,
  });
});

test("multiple ticket panels persist per guild and the ticket module can be toggled", async () => {
  const guildId = "17345678901234567";
  const panels = [
    {
      panel_id: "panel-support",
      name: "Support Discord",
      category_id: "27345678901234567",
      support_role_id: "37345678901234567",
      panel_channel_id: "47345678901234567",
      message_id: "57345678901234567",
    },
    {
      panel_id: "panel-twitch",
      name: "Support Twitch",
      category_id: "67345678901234567",
      support_role_id: "77345678901234567",
      panel_channel_id: "87345678901234567",
      message_id: null,
    },
  ];

  await Promise.all(panels.map((panel) =>
    databaseModule.saveGuildTicketPanel(guildId, panel),
  ));
  assert.deepEqual(
    (await databaseModule.getGuildTicketPanels(guildId))
      .map(({ panel_id, name, category_id, support_role_id, panel_channel_id, message_id }) =>
        ({ panel_id, name, category_id, support_role_id, panel_channel_id, message_id }),
      )
      .sort((left, right) => left.panel_id.localeCompare(right.panel_id)),
    [...panels].sort((left, right) => left.panel_id.localeCompare(right.panel_id)),
  );

  await databaseModule.setGuildTicketModuleEnabled(guildId, false);
  assert.equal((await databaseModule.getGuildSettings(guildId)).modules.tickets, false);
  await databaseModule.setGuildTicketModuleEnabled(guildId, true);
  assert.equal((await databaseModule.getGuildSettings(guildId)).modules.tickets, true);
  assert.equal((await databaseModule.getGuildTicketPanels(guildId)).length, 2);
});

test("status checks calculate rolling availability and open or resolve incidents", async () => {
  const now = Date.now();
  await databaseModule.recordStatusChecks([
    { serviceId: "website", checkedAt: now - 60_000, up: true, latencyMs: 42 },
    { serviceId: "website", checkedAt: now, up: false, latencyMs: 1000 },
    { serviceId: "dashboard", checkedAt: now, up: true, latencyMs: 35 },
    { serviceId: "bot", checkedAt: now, up: true, latencyMs: 80 },
  ]);

  let snapshot = await databaseModule.getStatusSnapshot({ now });
  assert.equal(snapshot.status, "outage");
  assert.equal(snapshot.services.find(({ id }) => id === "website").availability, 50);
  assert.equal(snapshot.services.find(({ id }) => id === "website").history.length, 30);
  assert.equal(snapshot.services.find(({ id }) => id === "website").history.at(-1), false);
  assert.equal(snapshot.incidents[0].serviceId, "website");
  assert.equal(snapshot.incidents[0].resolvedAt, null);
  const staleSnapshot = await databaseModule.getStatusSnapshot({ now: now + 5 * 60_000 });
  const staleWebsite = staleSnapshot.services.find(({ id }) => id === "website");
  assert.equal(staleWebsite.status, "unknown");
  assert.ok(staleWebsite.history.slice(-5).every((sample) => sample === null));

  await databaseModule.recordStatusChecks([
    { serviceId: "website", checkedAt: now + 1, up: true, latencyMs: 50 },
  ]);
  snapshot = await databaseModule.getStatusSnapshot({ now: now + 1 });
  assert.equal(snapshot.services.find(({ id }) => id === "website").status, "operational");
  assert.equal(snapshot.incidents[0].resolvedAt, now + 1);
});

test("only server owners or members with manage-guild/admin permission qualify", () => {
  assert.equal(authModule.hasManageGuildPermission({ owner: true, permissions: "0" }), true);
  assert.equal(authModule.hasManageGuildPermission({ owner: false, permissions: "32" }), true);
  assert.equal(authModule.hasManageGuildPermission({ owner: false, permissions: "8" }), true);
  assert.equal(authModule.hasManageGuildPermission({ owner: false, permissions: "1024" }), false);
});

test("expired dashboard sessions and OAuth states are removed", async () => {
  const expiredAt = Date.now() - 1;
  const sessionHash = "expired-dashboard-session";
  await databaseModule.saveSession(
    sessionHash,
    { id: "82345678901234567", username: "Expired Session", avatar: null },
    [],
    expiredAt,
  );
  await databaseModule.saveOAuthState("expired-oauth-state", "login", null, null, expiredAt);

  await databaseModule.cleanupExpiredAuthData();

  assert.equal(
    databaseModule.database.prepare("SELECT 1 FROM dashboard_sessions WHERE session_hash = ?").get(sessionHash),
    undefined,
  );
  assert.equal(
    databaseModule.database.prepare("SELECT 1 FROM oauth_states WHERE state_hash = ?").get("expired-oauth-state"),
    undefined,
  );
});

test("Discord OAuth tokens are encrypted and managed servers refresh automatically", async () => {
  const previousClientId = process.env.DISCORD_CLIENT_ID;
  const previousClientSecret = process.env.DISCORD_CLIENT_SECRET;
  const previousFetch = globalThis.fetch;
  process.env.DISCORD_CLIENT_ID = "test-client-id";
  process.env.DISCORD_CLIENT_SECRET = "test-client-secret";

  try {
    const tokenData = {
      accessToken: "test-access-token",
      refreshToken: "test-refresh-token",
      accessTokenExpiresAt: Date.now() + 60 * 60 * 1000,
    };
    const encryptedTokens = authModule.encryptOAuthTokens(tokenData);
    assert.equal(encryptedTokens.includes(tokenData.refreshToken), false);
    assert.deepEqual(authModule.decryptOAuthTokens(encryptedTokens), tokenData);

    const sessionToken = "f".repeat(64);
    const sessionHash = authModule.sha256(sessionToken);
    await databaseModule.saveSession(
      sessionHash,
      { id: "82345678901234567", username: "Guild Sync Test", avatar: null },
      [],
      Date.now() + 60 * 60 * 1000,
      encryptedTokens,
      Date.now() - 60_001,
    );

    let discordRequests = 0;
    globalThis.fetch = async (url, options) => {
      discordRequests += 1;
      assert.equal(String(url), "https://discord.com/api/v10/users/@me/guilds");
      assert.equal(options.headers.Authorization, `Bearer ${tokenData.accessToken}`);
      return Response.json([
        {
          id: "92345678901234567",
          name: "New manageable server",
          icon: null,
          owner: false,
          permissions: "32",
        },
      ]);
    };

    const { syncManageableGuilds } = await import("../src/lib/server/dashboard-guild-sync.mjs");
    const session = await databaseModule.getSession(sessionHash);
    const response = await syncManageableGuilds(session);
    assert.deepEqual(response, { changed: true });
    assert.equal(
      (await databaseModule.getSession(sessionHash)).guilds[0].name,
      "New manageable server",
    );

    const cachedResponse = await syncManageableGuilds(await databaseModule.getSession(sessionHash));
    assert.deepEqual(cachedResponse, { changed: false });
    assert.equal(discordRequests, 1);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousClientId === undefined) delete process.env.DISCORD_CLIENT_ID;
    else process.env.DISCORD_CLIENT_ID = previousClientId;
    if (previousClientSecret === undefined) delete process.env.DISCORD_CLIENT_SECRET;
    else process.env.DISCORD_CLIENT_SECRET = previousClientSecret;
  }
});

test("bot server synchronization replaces the stored server list", async () => {
  await databaseModule.replaceBotGuilds([
    { id: "32345678901234567", name: "Wolf Test", icon: null },
  ]);
  assert.equal(await databaseModule.hasBotJoinedGuild("32345678901234567"), true);
  const [storedGuild] = await databaseModule.getBotGuilds();
  assert.deepEqual(
    { guild_id: storedGuild.guild_id, name: storedGuild.name, icon: storedGuild.icon },
    { guild_id: "32345678901234567", name: "Wolf Test", icon: null },
  );

  await databaseModule.replaceBotGuilds([]);
  assert.equal(await databaseModule.hasBotJoinedGuild("32345678901234567"), false);
});

test("OAuth state comparison rejects missing, mismatched and truncated values", () => {
  const validState = "a".repeat(64);
  assert.equal(authModule.safeStateMatches(validState, validState), true);
  assert.equal(authModule.safeStateMatches(validState, "b".repeat(64)), false);
  assert.equal(authModule.safeStateMatches(validState, "same"), false);
  assert.equal(authModule.safeStateMatches(null, validState), false);
});

test("warnings are persisted per server and user", async () => {
  await databaseModule.storeWarning({
    guildId: "42345678901234567",
    userId: "52345678901234567",
    moderatorId: "62345678901234567",
    reason: "Test warning",
  });
  const [warning] = await databaseModule.getWarnings(
    "42345678901234567",
    "52345678901234567",
  );

  assert.equal(warning.reason, "Test warning");
  assert.equal(warning.moderatorId, "62345678901234567");
  assert.ok(warning.createdAt);
  assert.deepEqual(await databaseModule.getWarnings("42345678901234567", "72345678901234567"), []);
});

test("profile preferences persist language, theme, and custom colors", async () => {
  await databaseModule.saveUserPreferences("82345678901234567", {
    language: "en",
    theme: "custom",
    background_color: "#101010",
    surface_color: "#202020",
    accent_color: "#abcdef",
  });

  assert.deepEqual(await databaseModule.getUserPreferences("82345678901234567"), {
    language: "en",
    theme: "custom",
    background_color: "#101010",
    surface_color: "#202020",
    accent_color: "#abcdef",
  });
});

test("provider connections and social links remain scoped to one account", async () => {
  await databaseModule.saveUserConnection("92345678901234567", "twitch", {
    externalId: "twitch-user-1",
    displayName: "WolfStreamer",
    avatarUrl: "https://example.com/avatar.png",
  });
  assert.equal(
    (await databaseModule.getUserConnections("92345678901234567"))[0].display_name,
    "WolfStreamer",
  );
  assert.deepEqual(await databaseModule.getUserConnections("02345678901234567"), []);

  await databaseModule.replaceSocialLinks("92345678901234567", [
    { label: "Twitch", url: "https://twitch.tv/wolf" },
  ]);
  assert.equal(
    (await databaseModule.getSocialLinks("92345678901234567"))[0].url,
    "https://twitch.tv/wolf",
  );
});

test("notifications can be counted and marked read per account", async () => {
  await databaseModule.createUserNotification(
    "13345678901234567",
    "Preferences updated",
    "Dashboard preferences were saved.",
  );

  assert.equal(await databaseModule.getUnreadNotificationCount("13345678901234567"), 1);
  assert.equal(await databaseModule.getUnreadNotificationCount("23345678901234567"), 0);
  await databaseModule.markUserNotificationsRead("13345678901234567");
  assert.equal(await databaseModule.getUnreadNotificationCount("13345678901234567"), 0);
  assert.equal((await databaseModule.getUserNotifications("13345678901234567"))[0].readAt !== null, true);
});

test("live bot status only exposes servers the signed-in user can manage", () => {
  const manageableGuild = {
    id: "32345678901234567",
    name: "Managed server",
    icon: null,
    owner: true,
    permissions: "0",
  };
  const visibleGuildIds = filterBotGuildsForSession(
    { guilds: [manageableGuild] },
    [
      { guild_id: manageableGuild.id, name: manageableGuild.name, icon: null },
      { guild_id: "42345678901234567", name: "Unmanaged server", icon: null },
    ],
  );
  assert.deepEqual(visibleGuildIds, [manageableGuild.id]);
});
