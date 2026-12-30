import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const {
  handleTicketButton,
  createTranscriptBuffer,
  fetchTicketHistory,
  renderTranscriptHtml,
} = require("../utils/tickets.js");
const {
  getModerationPermissionRoleIds,
  isModerationAccessAllowed,
} = require("../utils/api.js");
const { isModerationTargetBlacklisted } = require("../utils/moderation.js");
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
    report_channel_id: null,
    ticket_transcript_channel_id: null,
    moderation_roles: {},
    moderation_settings: {
      minimum_warnings: 3,
      warning_window_days: 30,
      warning_action: "none",
      mute_duration_minutes: 10,
      temporary_ban_hours: 24,
    },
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

test("report channels persist per guild independently from logging channels", async () => {
  const firstGuild = "18345678901234567";
  const secondGuild = "19345678901234567";
  const reportChannelId = "28345678901234567";
  const logChannelId = "29345678901234567";

  await databaseModule.saveGuildReportChannel(firstGuild, reportChannelId);
  await databaseModule.saveGuildLogChannel(firstGuild, logChannelId);

  assert.equal((await databaseModule.getGuildSettings(firstGuild)).report_channel_id, reportChannelId);
  assert.equal((await databaseModule.getGuildSettings(firstGuild)).log_channel_id, logChannelId);
  assert.equal((await databaseModule.getGuildSettings(secondGuild)).report_channel_id, null);
});

test("moderation role assignments persist independently per guild and command", async () => {
  const firstGuild = "10345678901234567";
  const secondGuild = "11345678901234567";
  const moderationRoles = {
    ban: ["20345678901234567", "21345678901234567"],
    blacklist: ["23345678901234567"],
  };

  await databaseModule.saveGuildModerationRoles(firstGuild, moderationRoles);

  assert.deepEqual(
    (await databaseModule.getGuildSettings(firstGuild)).moderation_roles,
    moderationRoles,
  );
  assert.deepEqual(
    (await databaseModule.getGuildSettings(secondGuild)).moderation_roles,
    {},
  );
});

test("warning automation settings persist independently per guild", async () => {
  const firstGuild = "12345678901234567";
  const secondGuild = "13345678901234567";
  const moderationSettings = {
    minimum_warnings: 4,
    warning_window_days: 45,
    warning_action: "temporary_ban",
    mute_duration_minutes: 10,
    temporary_ban_hours: 24,
  };

  await databaseModule.saveGuildModerationSettings(firstGuild, moderationSettings);

  assert.deepEqual(
    (await databaseModule.getGuildSettings(firstGuild)).moderation_settings,
    moderationSettings,
  );
  assert.equal(
    (await databaseModule.getGuildSettings(secondGuild)).moderation_settings.warning_action,
    "none",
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

test("ticket transcript archive channel persists per guild", async () => {
  const firstGuild = "18345678901234567";
  const secondGuild = "19345678901234567";
  const archiveChannelId = "28345678901234567";

  await databaseModule.saveGuildTicketTranscriptChannel(firstGuild, archiveChannelId);

  assert.equal(
    (await databaseModule.getGuildSettings(firstGuild)).ticket_transcript_channel_id,
    archiveChannelId,
  );
  assert.equal(
    (await databaseModule.getGuildSettings(secondGuild)).ticket_transcript_channel_id,
    null,
  );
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

test("closing a ticket archives its transcript before deleting the channel", async () => {
  const ownerId = "18345678901234567";
  const supportRoleId = "28345678901234567";
  const archiveChannelId = "48345678901234567";
  const transcriptMessage = {
    id: "38345678901234567",
    createdTimestamp: 1,
    content: "Bitte helft mir.",
    author: { id: ownerId, username: "Mitglied" },
    member: { displayName: "Mitglied" },
    attachments: new Map(),
    embeds: [],
  };
  const transcriptMessages = new Map([[transcriptMessage.id, transcriptMessage]]);
  let deleted = false;
  const closeSteps = [];
  let reply;
  let staffTranscript;
  let requesterTranscript;
  const interaction = {
    customId: "wolf-ticket:close",
    guild: {
      channels: {
        fetch: async (id) => ({
          id,
          type: 0,
          send: async (payload) => {
            closeSteps.push("archive");
            staffTranscript = payload;
          },
        }),
      },
    },
    channel: {
      id: "38345678901234567",
      topic: `wolf-ticket:open:${ownerId}:${supportRoleId}:${archiveChannelId}`,
      name: "ticket-member",
      messages: { fetch: async () => transcriptMessages },
      delete: async () => {
        closeSteps.push("delete");
        deleted = true;
      },
    },
    member: { roles: { cache: { has: () => false } } },
    memberPermissions: { has: () => false },
    user: {
      id: ownerId,
      send: async (payload) => { requesterTranscript = payload; },
    },
    deferReply: async () => {},
    editReply: async (value) => { reply = value; },
    message: { edit: async () => {} },
  };

  await handleTicketButton(interaction);

  assert.equal(deleted, true);
  assert.deepEqual(closeSteps, ["archive", "delete"]);
  assert.equal(staffTranscript.files[0].name, `ticket-${interaction.channel.id}-transcript.html`);
  assert.equal(requesterTranscript.files[0].name, staffTranscript.files[0].name);
  assert.match(reply, /gelöscht/);
  assert.match(reply, /per DM/);
});

test("ticket stays open when transcript archival fails", async () => {
  const ownerId = "18345678901234567";
  const supportRoleId = "28345678901234567";
  let deleted = false;
  let reply;
  const interaction = {
    customId: "wolf-ticket:close",
    guild: {
      channels: {
        fetch: async (id) => ({
          id,
          type: 0,
          send: async () => { throw new Error("archive send failed"); },
        }),
      },
    },
    channel: {
      id: "38345678901234567",
      topic: `wolf-ticket:open:${ownerId}:${supportRoleId}:48345678901234567`,
      name: "ticket-member",
      messages: {
        fetch: async () => new Map([["1", {
          id: "1",
          createdTimestamp: 1,
          content: "Bitte helft mir.",
          author: { id: ownerId, username: "Mitglied" },
          attachments: new Map(),
          embeds: [],
        }]]),
      },
      delete: async () => { deleted = true; },
    },
    member: { roles: { cache: { has: () => false } } },
    memberPermissions: { has: () => false },
    user: {
      id: ownerId,
      send: async () => {},
    },
    deferReply: async () => {},
    editReply: async (value) => { reply = value; },
  };

  await handleTicketButton(interaction);

  assert.equal(deleted, false);
  assert.match(reply, /blieb offen/);
});

test("ticket transcript escapes message HTML and marks omitted history", () => {
  const html = renderTranscriptHtml(
    "ticket <member>",
    [{
      createdTimestamp: 1,
      content: "<script>alert(1)</script>",
      author: { id: "123", username: "Mitglied" },
      attachments: new Map(),
      embeds: [],
    }],
    "Ältere Nachrichten wurden ausgelassen.",
  );

  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /Ältere Nachrichten wurden ausgelassen/);
});

test("ticket transcript fetch is capped at 1000 messages and detects older history", async () => {
  let fetchCount = 0;
  const channel = {
    messages: {
      fetch: async ({ limit }) => {
        fetchCount += 1;
        const pageSize = fetchCount <= 10 ? limit : 1;
        return new Map(Array.from({ length: pageSize }, (_, index) => {
          const sequence = (fetchCount - 1) * 100 + index;
          const message = {
            id: String(sequence + 1),
            createdTimestamp: sequence,
          };
          return [message.id, message];
        }));
      },
    },
  };

  const history = await fetchTicketHistory(channel);

  assert.equal(history.messages.length, 1000);
  assert.equal(history.hasOlderMessages, true);
  assert.equal(fetchCount, 11);
});

test("large ticket transcripts stay within the Discord attachment size limit", () => {
  const messages = Array.from({ length: 1000 }, (_, index) => ({
    createdTimestamp: index,
    content: "x".repeat(9000),
    author: { id: String(index), username: "Mitglied" },
    attachments: new Map(),
    embeds: [],
  }));

  const transcript = createTranscriptBuffer("ticket-large", messages, false);

  assert.equal(transcript.truncated, true);
  assert.ok(transcript.buffer.byteLength <= 8 * 1024 * 1024);
  assert.match(transcript.buffer.toString("utf8"), /Dateigröße/);
});

test("module activation is stored per guild and toggles do not overwrite other modules", async () => {
  const guildId = "15345678901234567";

  await databaseModule.setGuildModuleEnabled(guildId, "welcome", false);
  await databaseModule.setGuildModuleEnabled(guildId, "logging", false);
  await databaseModule.setGuildModuleEnabled(guildId, "moderation", false);
  await databaseModule.setGuildModuleEnabled(guildId, "welcome", true);

  assert.deepEqual((await databaseModule.getGuildSettings(guildId)).modules, {
    welcome: true,
    logging: false,
    moderation: false,
  });
});

test("moderation role access overrides command permissions only when roles are configured", () => {
  assert.equal(isModerationAccessAllowed({
    isGuildOwner: false,
    isAdministrator: false,
    memberRoleIds: ["role-moderator"],
    configuredRoleIds: ["role-moderator"],
    fallbackPermissionRequired: true,
    fallbackPermissionGranted: false,
  }), true);
  assert.equal(isModerationAccessAllowed({
    isGuildOwner: false,
    isAdministrator: false,
    memberRoleIds: ["role-member"],
    configuredRoleIds: ["role-moderator"],
    fallbackPermissionRequired: true,
    fallbackPermissionGranted: true,
  }), false);
  assert.equal(isModerationAccessAllowed({
    isGuildOwner: true,
    isAdministrator: false,
    memberRoleIds: [],
    configuredRoleIds: ["role-moderator"],
    fallbackPermissionRequired: true,
    fallbackPermissionGranted: false,
  }), true);
  assert.equal(isModerationAccessAllowed({
    isGuildOwner: false,
    isAdministrator: false,
    memberRoleIds: [],
    configuredRoleIds: [],
    fallbackPermissionRequired: true,
    fallbackPermissionGranted: true,
  }), true);
  assert.equal(isModerationAccessAllowed({
    isGuildOwner: false,
    isAdministrator: false,
    memberRoleIds: ["role-moderator", "role-protected"],
    configuredRoleIds: ["role-moderator"],
    fallbackPermissionRequired: true,
    fallbackPermissionGranted: true,
  }), true);
  assert.equal(isModerationAccessAllowed({
    isGuildOwner: false,
    isAdministrator: true,
    memberRoleIds: ["role-protected"],
    configuredRoleIds: [],
    fallbackPermissionRequired: true,
    fallbackPermissionGranted: false,
  }), true);
});

test("moderation blacklist protects targets without blocking them from using commands", () => {
  const protectedMember = {
    roles: {
      cache: new Map([["role-protected", {}]]),
    },
  };
  const regularMember = {
    roles: {
      cache: new Map([["role-member", {}]]),
    },
  };

  assert.equal(isModerationTargetBlacklisted(protectedMember, ["role-protected"]), true);
  assert.equal(isModerationTargetBlacklisted(regularMember, ["role-protected"]), false);
  assert.equal(isModerationTargetBlacklisted(null, ["role-protected"]), false);
});

test("moderation permissions group remaining commands and preserve legacy role settings", () => {
  assert.deepEqual(getModerationPermissionRoleIds({ ban: ["role-ban"] }, "banlist"), ["role-ban"]);
  assert.deepEqual(getModerationPermissionRoleIds({ warnings: ["role-logs"] }, "warnings"), ["role-logs"]);
  assert.deepEqual(
    getModerationPermissionRoleIds({ banlist: ["role-a"], clear: ["role-b"], unban: ["role-a"] }, "unban"),
    ["role-a"],
  );
  assert.deepEqual(getModerationPermissionRoleIds({ clear: ["role-clear"] }, "clear"), []);
  assert.deepEqual(getModerationPermissionRoleIds({}, "report"), []);
});

test("team settings, availability, applications, ticket assignments and moderation activity persist per guild", async () => {
  const guildId = "15345678901234567";
  const userId = "25345678901234567";
  const positionId = "team-position-test";
  await databaseModule.setGuildTeamFeature(guildId, "calendar", true);
  assert.deepEqual(await databaseModule.getGuildTeamFeatures(guildId), { calendar: true });
  await databaseModule.saveGuildTeamConfig(guildId, ["35345678901234567"], ["45345678901234567"]);
  assert.deepEqual(await databaseModule.getGuildTeamConfig(guildId), {
    leadRoleIds: ["35345678901234567"],
    rankRoleIds: ["45345678901234567"],
  });

  await databaseModule.setTeamMemberStatus(guildId, userId, "limited", "Bis Freitag weniger aktiv");
  assert.equal((await databaseModule.getTeamMemberStatuses(guildId))[0].note, "Bis Freitag weniger aktiv");

  await databaseModule.saveTeamPosition({
    positionId,
    guildId,
    title: "Moderation",
    description: "Bewerbungen offen",
    rankRoleId: "45345678901234567",
    isInternal: true,
    createdBy: userId,
  });
  const savedPosition = (await databaseModule.getTeamPositions(guildId, true))[0];
  assert.equal(savedPosition.position_id, positionId);
  assert.equal(Boolean(savedPosition.is_internal), true);
  await databaseModule.updateTeamPosition(guildId, positionId, true, false, true);
  assert.equal(Boolean((await databaseModule.getTeamPositions(guildId, true))[0].is_internal), false);
  const editor = {
    translations: {
      "de-DE": {
        title: "Moderation",
        shortDescription: "Teamverstärkung",
        description: "Bewerbungen offen",
        applicantProfile: "",
        questions: [{
          id: "question-name",
          type: "short_text",
          text: "Twitch Name?",
          helpText: "",
          placeholder: "",
          required: true,
          minLength: 0,
          maxLength: 255,
          minValue: null,
          maxValue: null,
        }],
      },
    },
    settings: {
      isActive: true,
      isOpen: true,
      isInternal: false,
      imageData: "",
      defaultProbationDays: 30,
      allowedRoleIds: [],
      assignableRankRoleIds: [],
      assignableRoleIds: [],
      assignedMemberIds: [],
    },
  };
  await databaseModule.saveTeamPositionEditor(guildId, positionId, {
    title: "Moderation",
    description: "Bewerbungen offen",
    rankRoleId: null,
    isActive: true,
    isOpen: true,
    isInternal: false,
    editor,
  });
  assert.equal(JSON.parse((await databaseModule.getTeamPositions(guildId, true))[0].editor_json).translations["de-DE"].questions[0].type, "short_text");
  await databaseModule.createTeamApplication({
    applicationId: "team-application-test",
    guildId,
    positionId,
    userId,
    message: "Ich möchte dem Team helfen und bringe Erfahrung mit.",
  });
  assert.equal(await databaseModule.reviewTeamApplication(
    guildId,
    "team-application-test",
    "accepted",
    "35345678901234567",
    "Willkommen im Team",
  ), 1);
  assert.equal((await databaseModule.getTeamApplications(guildId))[0].status, "accepted");
  assert.equal(
    await databaseModule.reviewTeamApplication(
      guildId,
      "team-application-test",
      "rejected",
      "35345678901234567",
      "Bereits entschieden",
    ),
    0,
  );

  await databaseModule.setTeamTicketAssignment(
    guildId,
    "55345678901234567",
    userId,
    "35345678901234567",
  );
  assert.equal((await databaseModule.getTeamTicketAssignments(guildId))[0].user_id, userId);

  await databaseModule.recordModerationActivity({
    guildId,
    moderatorId: "35345678901234567",
    targetId: userId,
    action: "warn",
    reason: "Testgrund",
  });
  assert.equal((await databaseModule.getModerationActivity(guildId))[0].action, "warn");
});

test("team probation records are scoped by member and persist extensions and decisions", async () => {
  const guildId = "16345678901234567";
  const userId = "26345678901234567";
  const probationId = "team-probation-test";
  await databaseModule.createTeamProbation({
    probationId,
    guildId,
    userId,
    startDate: "2026-01-01",
    endDate: "2026-02-01",
    note: "Startnotiz",
    createdBy: "36345678901234567",
  });

  assert.equal((await databaseModule.getTeamProbations(guildId))[0].status, "active");
  assert.equal((await databaseModule.getTeamProbations(guildId, userId)).length, 1);
  assert.equal((await databaseModule.getTeamProbations(guildId, "46345678901234567")).length, 0);

  await databaseModule.updateTeamProbation(
    guildId,
    probationId,
    "active",
    "56345678901234567",
    "Verlängert",
    "2026-03-01",
  );
  let [probation] = await databaseModule.getTeamProbations(guildId);
  assert.equal(probation.end_date, "2026-03-01");
  assert.equal(probation.decision_note, "Verlängert");
  assert.equal(probation.reviewed_by, "56345678901234567");

  await databaseModule.updateTeamProbation(
    guildId,
    probationId,
    "passed",
    "66345678901234567",
    "Bestanden",
  );
  [probation] = await databaseModule.getTeamProbations(guildId);
  assert.equal(probation.status, "passed");
  assert.equal(probation.decision_note, "Bestanden");
});

test("team absence requests are scoped by member and persist leadership decisions", async () => {
  const guildId = "17345678901234567";
  const userId = "27345678901234567";
  const requestId = "team-absence-request-test";
  await databaseModule.createTeamAbsenceRequest({
    requestId,
    guildId,
    userId,
    startDate: "2026-06-10",
    endDate: "2026-06-12",
    reason: "Private Termine",
  });

  assert.equal((await databaseModule.getTeamAbsenceRequests(guildId))[0].status, "pending");
  assert.equal((await databaseModule.getTeamAbsenceRequests(guildId, userId)).length, 1);
  assert.equal((await databaseModule.getTeamAbsenceRequests(guildId, "37345678901234567")).length, 0);

  await databaseModule.reviewTeamAbsenceRequest(
    guildId,
    requestId,
    "approved",
    "37345678901234567",
    "Genehmigt",
  );
  const [absence] = await databaseModule.getTeamAbsenceRequests(guildId, userId);
  assert.equal(absence.status, "approved");
  assert.equal(absence.reviewed_by, "37345678901234567");
  assert.equal(absence.review_note, "Genehmigt");
  assert.equal(
    await databaseModule.reviewTeamAbsenceRequest(
      guildId,
      requestId,
      "rejected",
      "47345678901234567",
      "Bereits entschieden",
    ),
    0,
  );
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

test("warning automation triggers once at its recent-warning threshold", async () => {
  const guildId = "43345678901234567";
  const userId = "53345678901234567";
  await databaseModule.saveGuildModerationSettings(guildId, {
    minimum_warnings: 2,
    warning_window_days: 30,
    warning_action: "mute",
    mute_duration_minutes: 10,
    temporary_ban_hours: 24,
  });
  databaseModule.database.prepare(`
    INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, userId, "63345678901234567", "Expired warning", "2000-01-01 00:00:00");

  const warning = {
    guildId,
    userId,
    moderatorId: "63345678901234567",
    reason: "Threshold test",
  };
  const first = await databaseModule.storeWarning(warning);
  const second = await databaseModule.storeWarning(warning);
  const third = await databaseModule.storeWarning(warning);

  assert.deepEqual(first, { warningCount: 1, escalation: null });
  assert.deepEqual(second, {
    warningCount: 2,
    escalation: {
      action: "mute",
      mute_duration_minutes: 10,
      temporary_ban_hours: 24,
    },
  });
  assert.deepEqual(third, { warningCount: 3, escalation: null });
});

test("temporary bans remain scheduled until they are explicitly removed", async () => {
  const guildId = "44345678901234567";
  const userId = "54345678901234567";
  const expiresAt = Date.now() + 60_000;

  await databaseModule.scheduleTemporaryBan(guildId, userId, expiresAt);
  const [scheduledBan] = await databaseModule.getDueTemporaryBans(expiresAt);
  assert.deepEqual({ ...scheduledBan }, {
    guildId,
    userId,
    expiresAt,
  });

  await databaseModule.removeTemporaryBan(guildId, userId);
  assert.deepEqual(await databaseModule.getDueTemporaryBans(expiresAt), []);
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

test("team activity entries are limited to the requested range and attributed to members", async () => {
  const guildId = "32345678901234567";
  const moderatorId = "42345678901234567";
  const assigneeId = "52345678901234567";
  const { database } = databaseModule;
  const insertModeration = database.prepare(
    "INSERT INTO moderation_activity (guild_id, moderator_id, action, created_at) VALUES (?, ?, ?, ?)",
  );
  insertModeration.run(guildId, moderatorId, "warn", "2026-11-23 10:00:00");
  insertModeration.run(guildId, moderatorId, "kick", "2026-12-08 23:59:00");
  insertModeration.run(guildId, moderatorId, "warn", "2026-12-09 00:00:00");
  database.prepare(
    "INSERT INTO ticket_transcripts (transcript_id, guild_id, channel_id, ticket_name, closed_reason, html, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run("t-1", guildId, "62345678901234567", "ticket-1", "done", "<p>x</p>", "2026-12-01 12:00:00");
  database.prepare(
    "INSERT INTO team_ticket_assignments (guild_id, ticket_channel_id, user_id, assigned_by) VALUES (?, ?, ?, ?)",
  ).run(guildId, "62345678901234567", assigneeId, moderatorId);

  const entries = await databaseModule.getTeamActivityEntries(guildId, "2026-11-23", "2026-12-08");
  assert.deepEqual(entries.moderation.map((entry) => entry.day).sort(), ["2026-11-23", "2026-12-08"]);
  assert.deepEqual(entries.tickets, [{ userId: assigneeId, day: "2026-12-01" }]);
  assert.deepEqual(entries.voice, []);
});

test("voice support is recorded once per pair within 30 minutes and shows up in the activity entries", async () => {
  const guildId = "72345678901234567";
  const supporterId = "82345678901234567";
  const userId = "92345678901234567";
  const pair = { guildId, supporterId, userId };

  assert.equal(await databaseModule.recordTeamVoiceSupport(pair), true);
  assert.equal(await databaseModule.recordTeamVoiceSupport(pair), false);

  const today = new Date().toISOString().slice(0, 10);
  const entries = await databaseModule.getTeamActivityEntries(guildId, today, today);
  assert.equal(entries.voice.length, 1);
  assert.deepEqual(entries.voice[0], { userId: supporterId, day: today });
});

test("activity settings keep a valid support voice channel and drop invalid ones", async () => {
  const { sanitizeTeamFeatureSettings } = await import("../src/lib/team-feature-settings.mjs");
  assert.equal(sanitizeTeamFeatureSettings("activity", { supportVoiceChannelId: "12345678901234567" }).supportVoiceChannelId, "12345678901234567");
  assert.equal(sanitizeTeamFeatureSettings("activity", { supportVoiceChannelId: "kein-kanal" }).supportVoiceChannelId, "");
  assert.equal(sanitizeTeamFeatureSettings("activity", {}).includeVoiceSupport, true);
});

test("team roster settings keep valid values and fall back to defaults", async () => {
  const { sanitizeTeamFeatureSettings } = await import("../src/lib/team-feature-settings.mjs");
  const saved = sanitizeTeamFeatureSettings("discord_roster", {
    enabled: false,
    channelId: "12345678901234567",
    headerText: "x".repeat(3500),
    style: "compact",
  });
  assert.equal(saved.enabled, false);
  assert.equal(saved.channelId, "12345678901234567");
  assert.equal(saved.headerText.length, 3000);
  assert.equal(saved.style, "compact");

  const invalid = sanitizeTeamFeatureSettings("discord_roster", { channelId: "kanal", style: "unbekannt", headerText: 5 });
  assert.deepEqual(invalid, { enabled: true, channelId: "", headerText: "", style: "standard" });
});

test("team roster payload follows the chosen style and never pings members", async () => {
  const { buildTeamRosterPayload } = await import("../src/lib/server/team-roster.mjs");
  const groups = [
    { name: "Leitung", members: [{ userId: "11111111111111111", username: "anna", nickname: "Anna" }] },
    { name: "Support", members: [
      { userId: "22222222222222222", username: "ben", nickname: "Ben_1" },
      { userId: "33333333333333333", username: "cem", nickname: "Cem" },
    ] },
  ];
  const standard = buildTeamRosterPayload({ headerText: "Hallo Team", style: "standard", groups });
  assert.deepEqual(standard.allowed_mentions, { parse: [] });
  assert.equal(standard.embeds[0].description, "Hallo Team");
  assert.equal(standard.embeds[0].fields[0].name, "Leitung (1)");
  assert.equal(standard.embeds[0].fields[1].value, "<@22222222222222222>\n<@33333333333333333>");
  assert.equal(standard.embeds[0].footer.text, "3 Mitglieder");

  const names = buildTeamRosterPayload({ style: "names", groups });
  assert.equal(names.embeds[0].fields[1].value, "Ben\\_1, Cem");

  const compact = buildTeamRosterPayload({ headerText: "Hallo", style: "compact", groups });
  assert.match(compact.embeds[0].description, /^Hallo\n\n\*\*Leitung\*\* · <@11111111111111111>\n\*\*Support\*\* · /);

  const empty = buildTeamRosterPayload({ style: "standard", groups: [] });
  assert.equal(empty.embeds[0].description, "Noch keine Teammitglieder.");

  const many = Array.from({ length: 40 }, (_, index) => ({
    name: `Rolle ${index}`,
    members: Array.from({ length: 60 }, (_, member) => ({ userId: `${index}${String(member).padStart(16, "0")}`.slice(0, 18), username: "u", nickname: "u" })),
  }));
  const big = buildTeamRosterPayload({ style: "standard", groups: many });
  const size = JSON.stringify(big.embeds[0].fields).length + (big.embeds[0].description?.length || 0);
  assert.ok(big.embeds[0].fields.length <= 25);
  assert.ok(size < 6000);
  assert.match(big.embeds[0].footer.text, /Liste gekürzt/);
});

test("sending the team roster posts once and edits the same message afterwards", async () => {
  const { sendTeamRoster, TeamRosterError } = await import("../src/lib/server/team-roster.mjs");
  const guildId = "13345678901234567";
  const channelId = "23345678901234567";
  const leadRole = "33345678901234567";
  const rankRole = "43345678901234567";
  process.env.TOKEN = "test-token";

  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const method = options.method || "GET";
    calls.push({ method, target, body: options.body ? JSON.parse(options.body) : null });
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
    if (target.endsWith(`/guilds/${guildId}/roles`)) return json([{ id: leadRole, name: "Leitung" }, { id: rankRole, name: "Moderator" }]);
    if (target.includes(`/guilds/${guildId}/members`)) {
      return json([
        { user: { id: "53345678901234567", username: "anna" }, nick: "Anna", roles: [leadRole, rankRole] },
        { user: { id: "63345678901234567", username: "ben" }, nick: null, roles: [rankRole] },
        { user: { id: "73345678901234567", username: "gast" }, nick: null, roles: [] },
      ]);
    }
    if (method === "POST" && target.endsWith(`/channels/${channelId}/messages`)) return json({ id: "83345678901234567" });
    if (method === "PATCH") return json({ id: "83345678901234567" });
    return json({}, 404);
  };

  try {
    await databaseModule.saveGuildTeamConfig(guildId, [leadRole], [rankRole]);
    await assert.rejects(() => sendTeamRoster(guildId), (error) => error instanceof TeamRosterError && /Kanal/.test(error.message));

    await databaseModule.saveGuildTeamFeatureSettings(guildId, "discord_roster", { enabled: true, channelId, headerText: "Hi", style: "standard" });
    const first = await sendTeamRoster(guildId);
    assert.equal(first.created, true);
    assert.equal(first.memberCount, 2);
    const post = calls.find((call) => call.method === "POST");
    assert.deepEqual(post.body.embeds[0].fields.map((field) => field.name), ["Leitung (1)", "Moderator (1)"]);

    const second = await sendTeamRoster(guildId);
    assert.equal(second.created, false);
    assert.ok(calls.some((call) => call.method === "PATCH" && call.target.endsWith(`/channels/${channelId}/messages/83345678901234567`)));
    assert.equal(calls.filter((call) => call.method === "POST").length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("team page failures show Discord and token problems but hide everything else", async () => {
  const { teamPageFailure } = await import("../src/lib/server/page-errors.mjs");
  const originalError = console.error;
  console.error = () => {};
  try {
    const missing = teamPageFailure(new Error("TOKEN fehlt in der .env."), "Test");
    assert.equal(missing.status, 502);
    assert.match(await missing.text(), /Variable TOKEN fehlt in Netlify/);

    const unauthorized = teamPageFailure(new Error("Discord-Mitglied konnte nicht geladen werden (HTTP 401)."), "Test");
    assert.match(await unauthorized.text(), /HTTP 401\). Der Bot-Token ist ungültig/);

    const secret = teamPageFailure(new Error("connect ETIMEDOUT db.example.internal:3306"), "Test");
    const text = await secret.text();
    assert.doesNotMatch(text, /ETIMEDOUT|db\.example/);
    assert.match(text, /Netlify-Function-Logs/);
  } finally {
    console.error = originalError;
  }
});

test("team warnings settings keep a valid limit, allow an empty limit and drop old fields", async () => {
  const { sanitizeTeamFeatureSettings } = await import("../src/lib/team-feature-settings.mjs");
  assert.deepEqual(sanitizeTeamFeatureSettings("team_warnings", {}), { enabled: true, logChannelId: "", maxWarnings: 3 });
  assert.equal(sanitizeTeamFeatureSettings("team_warnings", { maxWarnings: 5 }).maxWarnings, 5);
  assert.equal(sanitizeTeamFeatureSettings("team_warnings", { maxWarnings: "7" }).maxWarnings, 7);
  assert.equal(sanitizeTeamFeatureSettings("team_warnings", { maxWarnings: null }).maxWarnings, null);
  assert.equal(sanitizeTeamFeatureSettings("team_warnings", { maxWarnings: "" }).maxWarnings, null);
  assert.equal(sanitizeTeamFeatureSettings("team_warnings", { maxWarnings: 99 }).maxWarnings, 20);
  assert.equal(sanitizeTeamFeatureSettings("team_warnings", { maxWarnings: 0 }).maxWarnings, 1);
  assert.equal(sanitizeTeamFeatureSettings("team_warnings", { maxWarnings: 2.5 }).maxWarnings, 3);
  const saved = sanitizeTeamFeatureSettings("team_warnings", { notifyMember: true, logChannelId: "12345678901234567" });
  assert.equal("notifyMember" in saved, false);
  assert.equal(saved.logChannelId, "12345678901234567");
});

test("application settings keep a valid background image and only replace it when sent", async () => {
  const { sanitizeTeamFeatureSettings } = await import("../src/lib/team-feature-settings.mjs");
  const image = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  const stored = sanitizeTeamFeatureSettings("applications", { backgroundImage: image, channelId: "12345678901234567", ticketCategoryId: "panel-1:3f2a-bc" });
  assert.equal(stored.backgroundImage, image);
  assert.equal(stored.ticketCategoryId, "panel-1:3f2a-bc");
  assert.equal(sanitizeTeamFeatureSettings("applications", { ticketCategoryId: "keine/gültige id" }).ticketCategoryId, "");

  // Ohne Bildfeld (normales Autosave) bleibt das gespeicherte Bild erhalten.
  assert.equal(sanitizeTeamFeatureSettings("applications", { enabled: false }, stored).backgroundImage, image);
  // Ein leerer Wert entfernt das Bild, ungültige Daten ebenfalls.
  assert.equal(sanitizeTeamFeatureSettings("applications", { backgroundImage: "" }, stored).backgroundImage, "");
  assert.equal(sanitizeTeamFeatureSettings("applications", { backgroundImage: "data:text/html;base64,PHNjcmlwdD4=" }, stored).backgroundImage, "");
  assert.equal(sanitizeTeamFeatureSettings("applications", { backgroundImage: 'data:image/png;base64,AAAA");x' }, stored).backgroundImage, "");
  assert.deepEqual(Object.keys(sanitizeTeamFeatureSettings("applications", {})), ["enabled", "channelId", "backgroundImage", "ticketCategoryId"]);
});

test("a new application is announced in the configured channel without pinging anyone", async () => {
  const { notifyNewApplication } = await import("../src/lib/server/team-applications.mjs");
  process.env.TOKEN = "test-token";
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ target: String(url), method: options.method, body: JSON.parse(options.body) });
    return new Response("{}", { status: 200 });
  };
  try {
    const sent = await notifyNewApplication({
      guildId: "14345678901234567",
      origin: "https://example.test",
      positionTitle: "Mod *Team*",
      userId: "24345678901234567",
      settings: { channelId: "34345678901234567" },
    });
    assert.equal(sent, true);
    assert.equal(calls[0].target, "https://discord.com/api/v10/channels/34345678901234567/messages");
    assert.deepEqual(calls[0].body.allowed_mentions, { parse: [] });
    assert.match(calls[0].body.embeds[0].description, /<@24345678901234567> hat sich auf \*\*Mod \\\*Team\\\*\*\* beworben/);
    assert.match(calls[0].body.embeds[0].fields[0].value, /example\.test\/team-dashboard\/14345678901234567\/eingang/);

    calls.length = 0;
    assert.equal(await notifyNewApplication({ guildId: "14345678901234567", origin: "https://example.test", positionTitle: "x", userId: "24345678901234567", settings: { channelId: "" } }), false);
    assert.equal(calls.length, 0);

    globalThis.fetch = async () => { throw new Error("offline"); };
    assert.equal(await notifyNewApplication({ guildId: "14345678901234567", origin: "https://example.test", positionTitle: "x", userId: "24345678901234567", settings: { channelId: "34345678901234567" } }), false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("ticket categories are offered as 'Kategorie (Panel)' across all panels of a server", async () => {
  const guildId = "15345678901234567";
  const { database } = databaseModule;
  const insert = database.prepare("INSERT INTO guild_ticket_panels (panel_id, guild_id, name, settings_json) VALUES (?, ?, ?, ?)");
  insert.run("panel-a", guildId, "Support Twitch", JSON.stringify({ categories: [{ id: "c1", name: "Support" }, { id: "c2", name: " Frage " }, { id: "c3", name: "" }] }));
  insert.run("panel-b", guildId, "Support Discord", JSON.stringify({ categories: [{ id: "c4", name: "Bug" }] }));
  insert.run("panel-c", guildId, "Ohne Kategorien", "kein json");

  const options = await databaseModule.getGuildTicketCategoryOptions(guildId);
  assert.deepEqual(options, [
    { id: "panel-a:c1", name: "Support (Support Twitch)" },
    { id: "panel-a:c2", name: "Frage (Support Twitch)" },
    { id: "panel-b:c4", name: "Bug (Support Discord)" },
  ]);
});

test("user teams include admin servers and servers where the user holds a team role", async () => {
  const { findUserTeams } = await import("../src/lib/server/user-teams.mjs");
  const botGuilds = [
    { guild_id: "11111111111111111", name: "Admin Server", icon: "abc" },
    { guild_id: "22222222222222222", name: "Rollen Server", icon: null },
    { guild_id: "33333333333333333", name: "Fremder Server", icon: null },
    { guild_id: "44444444444444444", name: "Ohne Config", icon: null },
    { guild_id: "55555555555555555", name: "Deaktiviert", icon: null },
    { guild_id: "66666666666666666", name: "Kaputt", icon: null },
  ];
  const role = (id) => ({ leadRoleIds: [], rankRoleIds: [id] });
  const configs = new Map([
    ["22222222222222222", role("r2")],
    ["33333333333333333", role("r3")],
    ["55555555555555555", role("r5")],
    ["66666666666666666", role("r6")],
  ]);
  const lookups = [];
  const teams = await findUserTeams({
    userId: "99999999999999999",
    adminGuildIds: ["11111111111111111"],
    botGuilds,
    configs,
    fetchMember: async (guildId) => {
      lookups.push(guildId);
      if (guildId === "66666666666666666") throw new Error("Discord down");
      return { roles: guildId === "22222222222222222" || guildId === "55555555555555555" ? ["r2", "r5"] : [] };
    },
    teamDashboardEnabled: async (guildId) => guildId !== "55555555555555555",
    profileNames: async () => new Map([["22222222222222222", "Zebra Crew"]]),
  });
  assert.deepEqual(teams.map((team) => [team.name, team.isAdmin]), [["Admin Server Team", true], ["Zebra Crew", false]]);
  assert.equal(teams[0].icon, "https://cdn.discordapp.com/icons/11111111111111111/abc.png?size=128");
  assert.equal(teams[1].icon, null);
  // Server ohne Team-Rollen und Admin-Server brauchen keine Discord-Abfrage.
  assert.deepEqual(lookups.sort(), ["22222222222222222", "33333333333333333", "55555555555555555", "66666666666666666"]);

  // Admins sehen ihren Server auch bei deaktiviertem Team-Dashboard.
  const adminOnly = await findUserTeams({
    userId: "99999999999999999", adminGuildIds: ["55555555555555555"], botGuilds, configs,
    fetchMember: async () => ({ roles: [] }), teamDashboardEnabled: async () => false, profileNames: async () => new Map(),
  });
  assert.deepEqual(adminOnly.map((team) => team.id), ["55555555555555555"]);
});

test("system status cards list the live services and mark the bot by its heartbeat", async () => {
  const { buildSystemServices } = await import("../src/lib/server/system-status.mjs");
  const now = 1_800_000_000_000;
  const fresh = buildSystemServices({ heartbeat: { lastSeenAt: now - 12_000 }, now });
  assert.deepEqual(fresh.map((service) => [service.name, service.status]), [
    ["Website", "operational"], ["Dashboard", "operational"], ["Team-Dashboard", "operational"], ["Discord-Bot", "operational"],
  ]);
  assert.equal(fresh[3].detail, "Heartbeat vor 12 s");
  assert.equal(buildSystemServices({ heartbeat: { lastSeenAt: now - 120_000 }, now })[3].status, "outage");
  const none = buildSystemServices({ heartbeat: undefined, now })[3];
  assert.deepEqual([none.status, none.detail], ["outage", "Kein Heartbeat"]);
});

test("concern log settings default to off and the log announces concerns without their content", async () => {
  const { sanitizeTeamFeatureSettings } = await import("../src/lib/team-feature-settings.mjs");
  assert.deepEqual(sanitizeTeamFeatureSettings("concerns", {}), { enabled: true, logEnabled: false, logChannelId: "" });
  assert.deepEqual(Object.keys(sanitizeTeamFeatureSettings("concerns", { anonymous: true })), ["enabled", "logEnabled", "logChannelId"]);

  const { logNewConcern } = await import("../src/lib/server/team-log.mjs");
  process.env.TOKEN = "test-token";
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ target: String(url), body: JSON.parse(options.body) });
    return new Response("{}", { status: 200 });
  };
  try {
    const base = { guildId: "16345678901234567", origin: "https://example.test", userId: "26345678901234567" };
    const on = { logEnabled: true, logChannelId: "36345678901234567" };
    assert.equal(await logNewConcern({ ...base, isAnonymous: true, settings: on }), true);
    assert.equal(calls[0].target, "https://discord.com/api/v10/channels/36345678901234567/messages");
    assert.deepEqual(calls[0].body.allowed_mentions, { parse: [] });
    assert.equal(calls[0].body.embeds[0].description, "Ein Teammitglied hat anonym ein Anliegen eingereicht.");
    assert.doesNotMatch(JSON.stringify(calls[0].body), /26345678901234567/);
    assert.match(calls[0].body.embeds[0].fields[0].value, /\/team-dashboard\/16345678901234567\/kummerkasten/);

    await logNewConcern({ ...base, isAnonymous: false, settings: on });
    assert.match(calls[1].body.embeds[0].description, /<@26345678901234567> hat ein Anliegen eingereicht/);

    calls.length = 0;
    assert.equal(await logNewConcern({ ...base, isAnonymous: false, settings: { logEnabled: false, logChannelId: "36345678901234567" } }), false);
    assert.equal(await logNewConcern({ ...base, isAnonymous: false, settings: { logEnabled: true, logChannelId: "" } }), false);
    assert.equal(calls.length, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the bot version is stored with the heartbeat, kept when a sync omits it, and cleaned", async () => {
  const { cleanBotVersion } = await import("../src/lib/status.mjs");
  assert.equal(cleanBotVersion("1.0.0"), "1.0.0");
  assert.equal(cleanBotVersion("2.3.1-beta+7"), "2.3.1-beta+7");
  for (const bad of ["", " 1.0", "<script>", "a".repeat(33), 5, null, undefined, "1.0 0"]) {
    assert.equal(cleanBotVersion(bad), null, String(bad));
  }

  await databaseModule.recordBotHeartbeat(3, 1_800_000_000_000, "1.2.3");
  assert.deepEqual({ ...(await databaseModule.getBotHeartbeat()) }, { lastSeenAt: 1_800_000_000_000, guildCount: 3, version: "1.2.3" });
  // Ein älterer Bot ohne Version überschreibt die bekannte Version nicht.
  await databaseModule.recordBotHeartbeat(4, 1_800_000_060_000, null);
  assert.deepEqual({ ...(await databaseModule.getBotHeartbeat()) }, { lastSeenAt: 1_800_000_060_000, guildCount: 4, version: "1.2.3" });
  await databaseModule.recordBotHeartbeat(4, 1_800_000_120_000, "1.3.0");
  assert.equal((await databaseModule.getBotHeartbeat()).version, "1.3.0");
});

test("release versions combine the package version with the commit count and never invent a number", async () => {
  const { createRequire } = await import("node:module");
  const { execSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { formatRelease, readBuildCount, resolveRelease } = createRequire(import.meta.url)("../utils/version.js");

  assert.equal(formatRelease("1.0.0", 412), "1.0.0.412");
  assert.equal(formatRelease("1.0.0", null), "1.0.0");
  assert.equal(formatRelease("1.0.0", 0), "1.0.0");

  // Vorgegebene Build-Nummer hat Vorrang.
  assert.equal(readBuildCount(tmpdir(), { WOLF_BUILD_NUMBER: "77" }), 77);
  assert.equal(readBuildCount(tmpdir(), { WOLF_BUILD_NUMBER: "abc" }), null);
  assert.match(resolveRelease(undefined, { WOLF_BUILD_NUMBER: "5" }), /^\d+\.\d+\.\d+\.5$/);

  const run = (cwd, command) => execSync(command, { cwd, stdio: "pipe" }).toString();
  const origin = mkdtempSync(join(tmpdir(), "wolf-version-"));
  run(origin, "git init -q");
  run(origin, 'git config user.email "t@example.test" && git config user.name "Test"');
  for (let index = 1; index <= 3; index += 1) {
    writeFileSync(join(origin, "file.txt"), String(index));
    run(origin, `git add . && git commit -q -m "commit ${index}"`);
  }
  assert.equal(readBuildCount(origin, {}), 3);

  // Flacher Klon: Der Verlauf fehlt, deshalb gibt es keine Nummer statt einer falschen.
  const shallow = mkdtempSync(join(tmpdir(), "wolf-version-shallow-"));
  run(shallow, `git clone -q --depth 1 file://${origin} clone`);
  assert.equal(readBuildCount(join(shallow, "clone"), {}), null);

  // Kein Git-Verzeichnis: ebenfalls keine Nummer.
  assert.equal(readBuildCount(mkdtempSync(join(tmpdir(), "wolf-version-none-")), {}), null);
});
