import "dotenv/config";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import mysql from "mysql2/promise";
import { statusMonitorIntervalMs, statusServices } from "../status.mjs";

const defaultModerationSettings = {
  minimum_warnings: 3,
  warning_window_days: 30,
  warning_action: "none",
  mute_duration_minutes: 10,
  temporary_ban_hours: 24,
};

function parseModerationSettings(value) {
  return {
    ...defaultModerationSettings,
    ...JSON.parse(value || "{}"),
  };
}

const mysqlEnvironmentNames = ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD"];
const hasMysqlConfiguration = mysqlEnvironmentNames.some((name) =>
  Boolean(process.env[name]?.trim()),
);
const isNetlify = process.env.NETLIFY === "true";
const isVercel = process.env.VERCEL === "1" || process.env.VERCEL === "true";

if ((isNetlify || isVercel) && !hasMysqlConfiguration) {
  const platform = isVercel ? "Vercel" : "Netlify";
  throw new Error(`${platform} benötigt eine dauerhafte Datenbank. Setze DB_HOST, DB_NAME, DB_USER und DB_PASSWORD.`);
}
if (hasMysqlConfiguration && mysqlEnvironmentNames.some((name) => !process.env[name])) {
  throw new Error("Für die MySQL-Datenbank müssen DB_HOST, DB_NAME, DB_USER und DB_PASSWORD gesetzt sein.");
}

const useMysql = hasMysqlConfiguration;
let sqliteDatabase = null;
let mysqlPool = null;

if (useMysql) {
  const port = Number(process.env.DB_PORT || 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("DB_PORT muss eine gültige Portnummer sein.");
  }

  mysqlPool = mysql.createPool({
    host: process.env.DB_HOST,
    port,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 3,
    queueLimit: 0,
    charset: "utf8mb4",
    dateStrings: true,
    enableKeepAlive: true,
    ssl: process.env.DB_SSL === "false" ? undefined : {},
  });
} else {
  const databasePath = process.env.WOLF_DATABASE_PATH
    ? resolve(process.env.WOLF_DATABASE_PATH)
    : join(process.cwd(), ".data", "wolf.sqlite");
  mkdirSync(dirname(databasePath), { recursive: true });
  sqliteDatabase = new DatabaseSync(databasePath);
  sqliteDatabase.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS guild_settings (
      guild_id TEXT PRIMARY KEY,
      welcome_enabled INTEGER NOT NULL DEFAULT 0,
      welcome_channel_id TEXT,
      welcome_message TEXT NOT NULL DEFAULT '👋 Willkommen {user}!',
      leave_enabled INTEGER NOT NULL DEFAULT 0,
      leave_channel_id TEXT,
      leave_message TEXT NOT NULL DEFAULT '😢 {user} hat den Server verlassen.',
      log_channel_id TEXT,
      report_channel_id TEXT,
      ticket_transcript_channel_id TEXT,
      ticket_transcripts_enabled INTEGER NOT NULL DEFAULT 1,
      moderation_roles_json TEXT NOT NULL DEFAULT '{}',
      moderation_settings_json TEXT NOT NULL DEFAULT '{}',
      modules_json TEXT NOT NULL DEFAULT '{}',
      language TEXT,
      timezone TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS guild_ticket_settings (
      guild_id TEXT PRIMARY KEY,
      category_id TEXT NOT NULL,
      support_role_id TEXT NOT NULL,
      panel_channel_id TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS guild_ticket_panels (
      panel_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category_id TEXT,
      support_role_id TEXT,
      panel_channel_id TEXT,
      message_id TEXT,
      settings_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS guild_ticket_panels_guild_idx ON guild_ticket_panels (guild_id);

    CREATE TABLE IF NOT EXISTS ticket_transcripts (
      transcript_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      requester_id TEXT,
      ticket_name TEXT NOT NULL,
      closed_reason TEXT NOT NULL,
      html TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS guild_ticket_rating_settings (
      guild_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      question TEXT NOT NULL DEFAULT 'Wie zufrieden bist du mit unserem Support?',
      channel_id TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS ticket_ratings (
      transcript_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS ticket_ratings_guild_time_idx
      ON ticket_ratings (guild_id, created_at);

    CREATE TABLE IF NOT EXISTS guild_team_config (
      guild_id TEXT PRIMARY KEY,
      lead_role_ids_json TEXT NOT NULL DEFAULT '[]',
      rank_role_ids_json TEXT NOT NULL DEFAULT '[]',
      profile_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS guild_team_career_settings (
      guild_id TEXT PRIMARY KEY,
      settings_json TEXT NOT NULL DEFAULT '{"groups":[],"careers":[]}',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS guild_team_rank_settings (
      guild_id TEXT PRIMARY KEY,
      settings_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS guild_team_calendar_settings (
      guild_id TEXT PRIMARY KEY,
      settings_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS guild_team_feature_settings (
      guild_id TEXT NOT NULL,
      feature_key TEXT NOT NULL,
      settings_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (guild_id, feature_key)
    );
    CREATE TABLE IF NOT EXISTS guild_team_features (
      guild_id TEXT NOT NULL,
      feature_key TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (guild_id, feature_key)
    );
    CREATE TABLE IF NOT EXISTS guild_team_domains (
      guild_id TEXT PRIMARY KEY,
      dashboard_host TEXT NOT NULL DEFAULT '',
      applications_host TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS guild_team_custom_links (
      guild_id TEXT PRIMARY KEY,
      links_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS team_member_status (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS team_absence_requests (
      request_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewed_by TEXT,
      review_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS team_absence_requests_guild_status_start_idx
      ON team_absence_requests (guild_id, status, start_date);
    CREATE INDEX IF NOT EXISTS team_absence_requests_guild_user_idx
      ON team_absence_requests (guild_id, user_id, status);
    CREATE TABLE IF NOT EXISTS team_positions (
      position_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      rank_role_id TEXT,
      is_open INTEGER NOT NULL DEFAULT 1,
      is_internal INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      editor_json TEXT NOT NULL DEFAULT '{}',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS team_positions_guild_open_idx
      ON team_positions (guild_id, is_open, created_at);
    CREATE TABLE IF NOT EXISTS team_applications (
      application_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      position_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewer_id TEXT,
      review_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (guild_id, position_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS team_applications_guild_status_idx
      ON team_applications (guild_id, status, created_at);
    CREATE TABLE IF NOT EXISTS team_probations (
      probation_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      decision_note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      reviewed_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS team_probations_guild_status_end_idx
      ON team_probations (guild_id, status, end_date);
    CREATE TABLE IF NOT EXISTS team_ticket_assignments (
      guild_id TEXT NOT NULL,
      ticket_channel_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      assigned_by TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (guild_id, ticket_channel_id)
    );
    CREATE TABLE IF NOT EXISTS team_workspace_items (
      workspace_item_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      item_type TEXT NOT NULL,
      created_by TEXT,
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      start_at TEXT,
      end_at TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS team_workspace_items_guild_type_time_idx
      ON team_workspace_items (guild_id, item_type, created_at DESC);
    CREATE TABLE IF NOT EXISTS moderation_activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      moderator_id TEXT NOT NULL,
      target_id TEXT,
      action TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS moderation_activity_guild_time_idx
      ON moderation_activity (guild_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS team_voice_support (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      supporter_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS team_voice_support_guild_time_idx
      ON team_voice_support (guild_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS dashboard_sessions (
      session_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      avatar TEXT,
      guilds_json TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      oauth_tokens TEXT,
      guilds_synced_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS oauth_states (
      state_hash TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      guild_id TEXT,
      session_hash TEXT,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bot_guilds (
      guild_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon TEXT
    );

    CREATE TABLE IF NOT EXISTS bot_heartbeat (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_seen_at INTEGER NOT NULL,
      guild_count INTEGER NOT NULL,
      version TEXT
    );

    CREATE TABLE IF NOT EXISTS status_checks (
      service_id TEXT NOT NULL,
      checked_at INTEGER NOT NULL,
      is_up INTEGER NOT NULL,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (service_id, checked_at)
    );
    CREATE INDEX IF NOT EXISTS status_checks_service_time_idx
      ON status_checks (service_id, checked_at DESC);

    CREATE TABLE IF NOT EXISTS status_incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_id TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      resolved_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS status_incidents_started_idx
      ON status_incidents (started_at DESC);

    CREATE TABLE IF NOT EXISTS warnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      moderator_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS warnings_guild_user_idx
      ON warnings (guild_id, user_id, id DESC);

    CREATE TABLE IF NOT EXISTS warning_automation_locks (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS temporary_bans (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS temporary_bans_expires_idx
      ON temporary_bans (expires_at);

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id TEXT PRIMARY KEY,
      language TEXT NOT NULL DEFAULT 'de',
      theme TEXT NOT NULL DEFAULT 'dark',
      background_color TEXT NOT NULL DEFAULT '#101116',
      surface_color TEXT NOT NULL DEFAULT '#191a22',
      accent_color TEXT NOT NULL DEFAULT '#a68aff',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS user_connections (
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      external_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      connected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, provider)
    );

    CREATE TABLE IF NOT EXISTS user_social_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      label TEXT NOT NULL,
      url TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      read_at TEXT
    );
    CREATE INDEX IF NOT EXISTS user_notifications_unread_idx
      ON user_notifications (user_id, read_at, id DESC);
  `);

  const botHeartbeatColumns = new Set(
    sqliteDatabase.prepare("PRAGMA table_info(bot_heartbeat)").all().map((column) => column.name),
  );
  if (!botHeartbeatColumns.has("version")) {
    sqliteDatabase.exec("ALTER TABLE bot_heartbeat ADD COLUMN version TEXT");
  }

  const teamPositionColumns = new Set(
    sqliteDatabase.prepare("PRAGMA table_info(team_positions)").all().map((column) => column.name),
  );
  if (!teamPositionColumns.has("is_internal")) {
    sqliteDatabase.exec("ALTER TABLE team_positions ADD COLUMN is_internal INTEGER NOT NULL DEFAULT 0");
  }
  if (!teamPositionColumns.has("is_active")) {
    sqliteDatabase.exec("ALTER TABLE team_positions ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1");
  }
  if (!teamPositionColumns.has("editor_json")) {
    sqliteDatabase.exec("ALTER TABLE team_positions ADD COLUMN editor_json TEXT NOT NULL DEFAULT '{}'");
  }
  const guildSettingsColumns = new Set(
    sqliteDatabase.prepare("PRAGMA table_info(guild_settings)").all().map((column) => column.name),
  );
  if (!guildSettingsColumns.has("log_channel_id")) {
    sqliteDatabase.exec("ALTER TABLE guild_settings ADD COLUMN log_channel_id TEXT");
  }
  if (!guildSettingsColumns.has("report_channel_id")) {
    sqliteDatabase.exec("ALTER TABLE guild_settings ADD COLUMN report_channel_id TEXT");
  }
  if (!guildSettingsColumns.has("ticket_transcript_channel_id")) {
    sqliteDatabase.exec("ALTER TABLE guild_settings ADD COLUMN ticket_transcript_channel_id TEXT");
  }
  if (!guildSettingsColumns.has("ticket_transcripts_enabled")) {
    sqliteDatabase.exec("ALTER TABLE guild_settings ADD COLUMN ticket_transcripts_enabled INTEGER NOT NULL DEFAULT 1");
  }
  const transcriptColumns = new Set(
    sqliteDatabase.prepare("PRAGMA table_info(ticket_transcripts)").all().map((column) => column.name),
  );
  if (!transcriptColumns.has("requester_id")) {
    sqliteDatabase.exec("ALTER TABLE ticket_transcripts ADD COLUMN requester_id TEXT");
  }
  if (!guildSettingsColumns.has("moderation_roles_json")) {
    sqliteDatabase.exec("ALTER TABLE guild_settings ADD COLUMN moderation_roles_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!guildSettingsColumns.has("moderation_settings_json")) {
    sqliteDatabase.exec("ALTER TABLE guild_settings ADD COLUMN moderation_settings_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!guildSettingsColumns.has("language")) {
    sqliteDatabase.exec("ALTER TABLE guild_settings ADD COLUMN language TEXT");
  }
  if (!guildSettingsColumns.has("timezone")) {
    sqliteDatabase.exec("ALTER TABLE guild_settings ADD COLUMN timezone TEXT");
  }
  const sessionColumns = new Set(
    sqliteDatabase.prepare("PRAGMA table_info(dashboard_sessions)").all().map((column) => column.name),
  );
  if (!sessionColumns.has("oauth_tokens")) {
    sqliteDatabase.exec("ALTER TABLE dashboard_sessions ADD COLUMN oauth_tokens TEXT");
  }
  if (!sessionColumns.has("guilds_synced_at")) {
    sqliteDatabase.exec("ALTER TABLE dashboard_sessions ADD COLUMN guilds_synced_at INTEGER NOT NULL DEFAULT 0");
  }
  const ticketPanelColumns = new Set(
    sqliteDatabase.prepare("PRAGMA table_info(guild_ticket_panels)").all().map((column) => column.name),
  );
  if (!ticketPanelColumns.has("settings_json")) {
    sqliteDatabase.exec("ALTER TABLE guild_ticket_panels ADD COLUMN settings_json TEXT NOT NULL DEFAULT '{}'");
  }
  const teamConfigColumns = new Set(
    sqliteDatabase.prepare("PRAGMA table_info(guild_team_config)").all().map((column) => column.name),
  );
  if (!teamConfigColumns.has("profile_json")) {
    sqliteDatabase.exec("ALTER TABLE guild_team_config ADD COLUMN profile_json TEXT NOT NULL DEFAULT '{}'");
  }
  sqliteDatabase.exec(`
    INSERT OR IGNORE INTO guild_ticket_panels (
      panel_id, guild_id, name, category_id, support_role_id, panel_channel_id
    )
    SELECT guild_id, guild_id, 'Support',
      category_id, support_role_id, panel_channel_id
    FROM guild_ticket_settings
  `);
}

export const database = sqliteDatabase;

if (useMysql) {
  const mysqlTables = [
    `CREATE TABLE IF NOT EXISTS guild_settings (
      guild_id VARCHAR(32) PRIMARY KEY,
      welcome_enabled TINYINT NOT NULL DEFAULT 0,
      welcome_channel_id VARCHAR(32) NULL,
      welcome_message TEXT NOT NULL,
      leave_enabled TINYINT NOT NULL DEFAULT 0,
      leave_channel_id VARCHAR(32) NULL,
      leave_message TEXT NOT NULL,
      log_channel_id VARCHAR(32) NULL,
      report_channel_id VARCHAR(32) NULL,
      ticket_transcript_channel_id VARCHAR(32) NULL,
      ticket_transcripts_enabled TINYINT NOT NULL DEFAULT 1,
      moderation_roles_json LONGTEXT NULL,
      moderation_settings_json LONGTEXT NULL,
      modules_json LONGTEXT NOT NULL,
      language VARCHAR(8) NULL,
      timezone VARCHAR(64) NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS dashboard_sessions (
      session_hash CHAR(64) PRIMARY KEY,
      user_id VARCHAR(32) NOT NULL,
      username VARCHAR(255) NOT NULL,
      avatar VARCHAR(128) NULL,
      guilds_json LONGTEXT NOT NULL,
      expires_at BIGINT NOT NULL,
      oauth_tokens TEXT NULL,
      guilds_synced_at BIGINT NOT NULL DEFAULT 0,
      KEY dashboard_sessions_expiry_idx (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_ticket_settings (
      guild_id VARCHAR(32) PRIMARY KEY,
      category_id VARCHAR(32) NOT NULL,
      support_role_id VARCHAR(32) NOT NULL,
      panel_channel_id VARCHAR(32) NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_ticket_panels (
      panel_id VARCHAR(64) PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      name VARCHAR(100) NOT NULL,
      category_id VARCHAR(32) NULL,
      support_role_id VARCHAR(32) NULL,
      panel_channel_id VARCHAR(32) NULL,
      message_id VARCHAR(32) NULL,
      settings_json LONGTEXT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY guild_ticket_panels_guild_idx (guild_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS ticket_transcripts (
      transcript_id CHAR(36) PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      channel_id VARCHAR(32) NOT NULL,
      requester_id VARCHAR(32) NULL,
      ticket_name VARCHAR(100) NOT NULL,
      closed_reason VARCHAR(1000) NOT NULL,
      html LONGTEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY ticket_transcripts_created_idx (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_ticket_rating_settings (
      guild_id VARCHAR(32) PRIMARY KEY,
      enabled TINYINT NOT NULL DEFAULT 0,
      question VARCHAR(200) NOT NULL DEFAULT 'Wie zufrieden bist du mit unserem Support?',
      channel_id VARCHAR(32) NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS ticket_ratings (
      transcript_id CHAR(36) PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      rating TINYINT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY ticket_ratings_guild_time_idx (guild_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_team_config (
      guild_id VARCHAR(32) PRIMARY KEY,
      lead_role_ids_json LONGTEXT NOT NULL,
      rank_role_ids_json LONGTEXT NOT NULL,
      profile_json LONGTEXT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_team_career_settings (
      guild_id VARCHAR(32) PRIMARY KEY,
      settings_json LONGTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_team_rank_settings (
      guild_id VARCHAR(32) PRIMARY KEY,
      settings_json LONGTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_team_calendar_settings (
      guild_id VARCHAR(32) PRIMARY KEY,
      settings_json LONGTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_team_feature_settings (
      guild_id VARCHAR(32) NOT NULL,
      feature_key VARCHAR(40) NOT NULL,
      settings_json LONGTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (guild_id, feature_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_team_features (
      guild_id VARCHAR(32) NOT NULL,
      feature_key VARCHAR(40) NOT NULL,
      enabled TINYINT NOT NULL DEFAULT 0,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (guild_id, feature_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_team_domains (
      guild_id VARCHAR(32) PRIMARY KEY,
      dashboard_host VARCHAR(253) NOT NULL DEFAULT '',
      applications_host VARCHAR(253) NOT NULL DEFAULT '',
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS guild_team_custom_links (
      guild_id VARCHAR(32) PRIMARY KEY,
      links_json LONGTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS team_member_status (
      guild_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'active',
      note VARCHAR(500) NOT NULL DEFAULT '',
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (guild_id, user_id),
      KEY team_member_status_guild_idx (guild_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS team_absence_requests (
      request_id VARCHAR(64) PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      reason VARCHAR(255) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending',
      reviewed_by VARCHAR(32) NULL,
      review_note VARCHAR(500) NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY team_absence_requests_guild_status_start_idx (guild_id, status, start_date),
      KEY team_absence_requests_guild_user_idx (guild_id, user_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS team_positions (
      position_id VARCHAR(64) PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      title VARCHAR(100) NOT NULL,
      description TEXT NOT NULL,
      rank_role_id VARCHAR(32) NULL,
      is_open TINYINT NOT NULL DEFAULT 1,
      is_internal TINYINT NOT NULL DEFAULT 0,
      is_active TINYINT NOT NULL DEFAULT 1,
      editor_json LONGTEXT NOT NULL,
      created_by VARCHAR(32) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY team_positions_guild_open_idx (guild_id, is_open, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS team_applications (
      application_id VARCHAR(64) PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      position_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      message TEXT NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending',
      reviewer_id VARCHAR(32) NULL,
      review_note TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY team_application_unique_user (guild_id, position_id, user_id),
      KEY team_applications_guild_status_idx (guild_id, status, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS team_probations (
      probation_id VARCHAR(64) PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'active',
      decision_note TEXT NOT NULL,
      created_by VARCHAR(32) NOT NULL,
      reviewed_by VARCHAR(32) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY team_probations_guild_status_end_idx (guild_id, status, end_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS team_ticket_assignments (
      guild_id VARCHAR(32) NOT NULL,
      ticket_channel_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      assigned_by VARCHAR(32) NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (guild_id, ticket_channel_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS team_workspace_items (
      workspace_item_id CHAR(36) PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      item_type VARCHAR(32) NOT NULL,
      created_by VARCHAR(32) NULL,
      is_anonymous TINYINT NOT NULL DEFAULT 0,
      title VARCHAR(200) NOT NULL DEFAULT '',
      body LONGTEXT NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'open',
      start_at DATETIME NULL,
      end_at DATETIME NULL,
      metadata_json LONGTEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY team_workspace_items_guild_type_time_idx (guild_id, item_type, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS moderation_activity (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      moderator_id VARCHAR(32) NOT NULL,
      target_id VARCHAR(32) NULL,
      action VARCHAR(32) NOT NULL,
      reason TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY moderation_activity_guild_time_idx (guild_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS team_voice_support (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      supporter_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY team_voice_support_guild_time_idx (guild_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS oauth_states (
      state_hash CHAR(64) PRIMARY KEY,
      kind VARCHAR(64) NOT NULL,
      guild_id VARCHAR(32) NULL,
      session_hash CHAR(64) NULL,
      expires_at BIGINT NOT NULL,
      KEY oauth_states_expiry_idx (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS bot_guilds (
      guild_id VARCHAR(32) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      icon VARCHAR(255) NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS bot_heartbeat (
      id TINYINT PRIMARY KEY,
      last_seen_at BIGINT NOT NULL,
      guild_count INT NOT NULL,
      version VARCHAR(32) NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS status_checks (
      service_id VARCHAR(32) NOT NULL,
      checked_at BIGINT NOT NULL,
      is_up TINYINT NOT NULL,
      latency_ms INT NOT NULL DEFAULT 0,
      PRIMARY KEY (service_id, checked_at),
      KEY status_checks_service_time_idx (service_id, checked_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS status_incidents (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      service_id VARCHAR(32) NOT NULL,
      started_at BIGINT NOT NULL,
      resolved_at BIGINT NULL,
      KEY status_incidents_started_idx (started_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS warnings (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      guild_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      moderator_id VARCHAR(32) NOT NULL,
      reason TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY warnings_guild_user_idx (guild_id, user_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS warning_automation_locks (
      guild_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS temporary_bans (
      guild_id VARCHAR(32) NOT NULL,
      user_id VARCHAR(32) NOT NULL,
      expires_at BIGINT NOT NULL,
      PRIMARY KEY (guild_id, user_id),
      KEY temporary_bans_expires_idx (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS user_preferences (
      user_id VARCHAR(32) PRIMARY KEY,
      language VARCHAR(8) NOT NULL DEFAULT 'de',
      theme VARCHAR(16) NOT NULL DEFAULT 'dark',
      background_color CHAR(7) NOT NULL DEFAULT '#101116',
      surface_color CHAR(7) NOT NULL DEFAULT '#191a22',
      accent_color CHAR(7) NOT NULL DEFAULT '#a68aff',
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS user_connections (
      user_id VARCHAR(32) NOT NULL,
      provider VARCHAR(32) NOT NULL,
      external_id VARCHAR(255) NOT NULL,
      display_name VARCHAR(255) NOT NULL,
      avatar_url TEXT NULL,
      connected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, provider)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS user_social_links (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id VARCHAR(32) NOT NULL,
      label VARCHAR(40) NOT NULL,
      url VARCHAR(2048) NOT NULL,
      KEY user_social_links_user_idx (user_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS user_notifications (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id VARCHAR(32) NOT NULL,
      title VARCHAR(255) NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      read_at TIMESTAMP NULL,
      KEY user_notifications_unread_idx (user_id, read_at, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  ];
  for (const statement of mysqlTables) await mysqlPool.query(statement);
  const [ticketPanelSettingsColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'guild_ticket_panels'
      AND column_name = 'settings_json'
  `);
  if (Number(ticketPanelSettingsColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE guild_ticket_panels ADD COLUMN settings_json LONGTEXT NULL AFTER message_id");
  }
  const [ticketTranscriptRequesterColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'ticket_transcripts'
      AND column_name = 'requester_id'
  `);
  if (Number(ticketTranscriptRequesterColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE ticket_transcripts ADD COLUMN requester_id VARCHAR(32) NULL AFTER channel_id");
  }
  const [teamPositionColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'team_positions'
      AND column_name = 'is_internal'
  `);
  if (Number(teamPositionColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE team_positions ADD COLUMN is_internal TINYINT NOT NULL DEFAULT 0");
  }
  const [teamPositionActiveColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'team_positions'
      AND column_name = 'is_active'
  `);
  if (Number(teamPositionActiveColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE team_positions ADD COLUMN is_active TINYINT NOT NULL DEFAULT 1");
  }
  const [teamPositionEditorColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'team_positions'
      AND column_name = 'editor_json'
  `);
  if (Number(teamPositionEditorColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE team_positions ADD COLUMN editor_json LONGTEXT NULL");
    await mysqlPool.query("UPDATE team_positions SET editor_json = '{}' WHERE editor_json IS NULL");
    await mysqlPool.query("ALTER TABLE team_positions MODIFY editor_json LONGTEXT NOT NULL");
  }
  const [teamConfigProfileColumns] = await mysqlPool.query(`
    SELECT IS_NULLABLE
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'guild_team_config'
      AND column_name = 'profile_json'
  `);
  const [botHeartbeatVersionColumns] = await mysqlPool.query(`
    SELECT COLUMN_NAME
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'bot_heartbeat'
      AND column_name = 'version'
  `);
  if (botHeartbeatVersionColumns.length === 0) {
    await mysqlPool.query("ALTER TABLE bot_heartbeat ADD COLUMN version VARCHAR(32) NULL");
  }
  if (teamConfigProfileColumns.length === 0) {
    await mysqlPool.query("ALTER TABLE guild_team_config ADD COLUMN profile_json LONGTEXT NULL");
  } else if (teamConfigProfileColumns[0].IS_NULLABLE === "NO") {
    await mysqlPool.query("ALTER TABLE guild_team_config MODIFY COLUMN profile_json LONGTEXT NULL");
  }
  const [reportChannelColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'guild_settings'
      AND column_name = 'report_channel_id'
  `);
  if (Number(reportChannelColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE guild_settings ADD COLUMN report_channel_id VARCHAR(32) NULL");
  }
  const [ticketTranscriptChannelColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'guild_settings'
      AND column_name = 'ticket_transcript_channel_id'
  `);
  if (Number(ticketTranscriptChannelColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE guild_settings ADD COLUMN ticket_transcript_channel_id VARCHAR(32) NULL");
  }
  const [ticketTranscriptsEnabledColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'guild_settings'
      AND column_name = 'ticket_transcripts_enabled'
  `);
  if (Number(ticketTranscriptsEnabledColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE guild_settings ADD COLUMN ticket_transcripts_enabled TINYINT NOT NULL DEFAULT 1");
  }
  const [moderationRoleColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'guild_settings'
      AND column_name = 'moderation_roles_json'
  `);
  if (Number(moderationRoleColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE guild_settings ADD COLUMN moderation_roles_json LONGTEXT NULL");
  }
  const [moderationSettingsColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'guild_settings'
      AND column_name = 'moderation_settings_json'
  `);
  if (Number(moderationSettingsColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE guild_settings ADD COLUMN moderation_settings_json LONGTEXT NULL");
  }
  const [languageColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'guild_settings'
      AND column_name = 'language'
  `);
  if (Number(languageColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE guild_settings ADD COLUMN language VARCHAR(8) NULL");
  }
  const [timezoneColumns] = await mysqlPool.query(`
    SELECT COUNT(*) AS column_count
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'guild_settings'
      AND column_name = 'timezone'
  `);
  if (Number(timezoneColumns[0].column_count) === 0) {
    await mysqlPool.query("ALTER TABLE guild_settings ADD COLUMN timezone VARCHAR(64) NULL");
  }
  await mysqlPool.query(`
    INSERT IGNORE INTO guild_ticket_panels (
      panel_id, guild_id, name, category_id, support_role_id, panel_channel_id
    )
    SELECT guild_id, guild_id, 'Support',
      category_id, support_role_id, panel_channel_id
    FROM guild_ticket_settings
  `);
}

const retryableMysqlReadErrors = new Set([
  "ECONNRESET",
  "PROTOCOL_CONNECTION_LOST",
  "ETIMEDOUT",
  "EPIPE",
]);

async function executeMysqlRead(sql, parameters, connection = null) {
  const executor = connection || mysqlPool;
  try {
    return await executor.execute(sql, parameters);
  } catch (error) {
    if (connection || !retryableMysqlReadErrors.has(error?.code) || !mysqlPool) throw error;
    await new Promise((resolve) => setTimeout(resolve, 150));
    return mysqlPool.execute(sql, parameters);
  }
}

async function selectOne(sql, parameters = [], connection = null) {
  if (mysqlPool) {
    const [rows] = await executeMysqlRead(sql, parameters, connection);
    return rows[0] ?? null;
  }
  return sqliteDatabase.prepare(sql).get(...parameters) ?? null;
}

async function selectMany(sql, parameters = [], connection = null) {
  if (mysqlPool) {
    const [rows] = await executeMysqlRead(sql, parameters, connection);
    return rows;
  }
  return sqliteDatabase.prepare(sql).all(...parameters);
}

async function execute(sql, parameters = [], connection = null) {
  if (mysqlPool) {
    const [result] = await (connection || mysqlPool).execute(sql, parameters);
    return result;
  }
  return sqliteDatabase.prepare(sql).run(...parameters);
}

async function withTransaction(callback) {
  if (mysqlPool) {
    const connection = await mysqlPool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await callback(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  sqliteDatabase.exec("BEGIN IMMEDIATE");
  try {
    const result = await callback(null);
    sqliteDatabase.exec("COMMIT");
    return result;
  } catch (error) {
    sqliteDatabase.exec("ROLLBACK");
    throw error;
  }
}

export async function closeDatabase() {
  if (mysqlPool) {
    const pool = mysqlPool;
    mysqlPool = null;
    await pool.end();
    return;
  }
  if (sqliteDatabase) {
    sqliteDatabase.close();
    sqliteDatabase = null;
  }
}

export async function migrateSqliteToMysql(sourcePath) {
  if (!mysqlPool) {
    throw new Error("Die SQLite-Migration benötigt die konfigurierte MySQL-Datenbank.");
  }
  if (!existsSync(sourcePath)) {
    throw new Error(`SQLite-Datenbank nicht gefunden: ${sourcePath}`);
  }

  const migrationTables = {
    guild_settings: [
      "guild_id", "welcome_enabled", "welcome_channel_id", "welcome_message",
      "leave_enabled", "leave_channel_id", "leave_message", "log_channel_id",
      "report_channel_id", "ticket_transcript_channel_id", "ticket_transcripts_enabled", "moderation_roles_json", "moderation_settings_json",
      "modules_json", "language", "timezone", "updated_at",
    ],
    guild_ticket_settings: [
      "guild_id", "category_id", "support_role_id", "panel_channel_id", "updated_at",
    ],
    guild_ticket_panels: [
      "panel_id", "guild_id", "name", "category_id", "support_role_id",
      "panel_channel_id", "message_id", "settings_json", "updated_at",
    ],
    ticket_transcripts: [
      "transcript_id", "guild_id", "channel_id", "requester_id", "ticket_name", "closed_reason", "html", "created_at",
    ],
    guild_ticket_rating_settings: ["guild_id", "enabled", "question", "channel_id", "updated_at"],
    ticket_ratings: ["transcript_id", "guild_id", "user_id", "rating", "created_at"],
    guild_team_config: ["guild_id", "lead_role_ids_json", "rank_role_ids_json", "profile_json", "updated_at"],
    guild_team_career_settings: ["guild_id", "settings_json", "updated_at"],
    guild_team_rank_settings: ["guild_id", "settings_json", "updated_at"],
    guild_team_calendar_settings: ["guild_id", "settings_json", "updated_at"],
    guild_team_feature_settings: ["guild_id", "feature_key", "settings_json", "updated_at"],
    guild_team_features: ["guild_id", "feature_key", "enabled", "updated_at"],
    guild_team_domains: ["guild_id", "dashboard_host", "applications_host", "updated_at"],
    guild_team_custom_links: ["guild_id", "links_json", "updated_at"],
    team_member_status: ["guild_id", "user_id", "status", "note", "updated_at"],
    team_absence_requests: [
      "request_id", "guild_id", "user_id", "start_date", "end_date", "reason",
      "status", "reviewed_by", "review_note", "created_at", "updated_at",
    ],
    team_positions: [
      "position_id", "guild_id", "title", "description", "rank_role_id", "is_open",
      "is_internal", "is_active", "editor_json",
      "created_by", "created_at", "updated_at",
    ],
    team_applications: [
      "application_id", "guild_id", "position_id", "user_id", "message", "status",
      "reviewer_id", "review_note", "created_at", "updated_at",
    ],
    team_probations: [
      "probation_id", "guild_id", "user_id", "start_date", "end_date", "status",
      "decision_note", "created_by", "reviewed_by", "created_at", "updated_at",
    ],
    team_ticket_assignments: [
      "guild_id", "ticket_channel_id", "user_id", "assigned_by", "updated_at",
    ],
    team_workspace_items: [
      "workspace_item_id", "guild_id", "item_type", "created_by", "is_anonymous",
      "title", "body", "status", "start_at", "end_at", "metadata_json", "created_at", "updated_at",
    ],
    moderation_activity: [
      "id", "guild_id", "moderator_id", "target_id", "action", "reason", "created_at",
    ],
    team_voice_support: ["id", "guild_id", "supporter_id", "user_id", "created_at"],
    dashboard_sessions: [
      "session_hash", "user_id", "username", "avatar", "guilds_json", "expires_at",
      "oauth_tokens", "guilds_synced_at",
    ],
    oauth_states: ["state_hash", "kind", "guild_id", "session_hash", "expires_at"],
    bot_guilds: ["guild_id", "name", "icon"],
    bot_heartbeat: ["id", "last_seen_at", "guild_count", "version"],
    status_checks: ["service_id", "checked_at", "is_up", "latency_ms"],
    status_incidents: ["id", "service_id", "started_at", "resolved_at"],
    warnings: ["id", "guild_id", "user_id", "moderator_id", "reason", "created_at"],
    temporary_bans: ["guild_id", "user_id", "expires_at"],
    user_preferences: [
      "user_id", "language", "theme", "background_color", "surface_color",
      "accent_color", "updated_at",
    ],
    user_connections: [
      "user_id", "provider", "external_id", "display_name", "avatar_url", "connected_at",
    ],
    user_social_links: ["id", "user_id", "label", "url"],
    user_notifications: ["id", "user_id", "title", "message", "created_at", "read_at"],
  };
  const migrationPrimaryKeys = {
    guild_settings: ["guild_id"],
    guild_ticket_settings: ["guild_id"],
    guild_ticket_panels: ["panel_id"],
    ticket_transcripts: ["transcript_id"],
    guild_ticket_rating_settings: ["guild_id"],
    ticket_ratings: ["transcript_id"],
    guild_team_config: ["guild_id"],
    guild_team_career_settings: ["guild_id"],
    guild_team_rank_settings: ["guild_id"],
    guild_team_calendar_settings: ["guild_id"],
    guild_team_feature_settings: ["guild_id", "feature_key"],
    guild_team_features: ["guild_id", "feature_key"],
    guild_team_domains: ["guild_id"],
    guild_team_custom_links: ["guild_id"],
    team_member_status: ["guild_id", "user_id"],
    team_absence_requests: ["request_id"],
    team_positions: ["position_id"],
    team_applications: ["application_id"],
    team_probations: ["probation_id"],
    team_ticket_assignments: ["guild_id", "ticket_channel_id"],
    team_workspace_items: ["workspace_item_id"],
    moderation_activity: ["id"],
    team_voice_support: ["id"],
    dashboard_sessions: ["session_hash"],
    oauth_states: ["state_hash"],
    bot_guilds: ["guild_id"],
    bot_heartbeat: ["id"],
    status_checks: ["service_id", "checked_at"],
    status_incidents: ["id"],
    warnings: ["id"],
    temporary_bans: ["guild_id", "user_id"],
    user_preferences: ["user_id"],
    user_connections: ["user_id", "provider"],
    user_social_links: ["id"],
    user_notifications: ["id"],
  };
  const legacyDefaults = {
    "guild_settings.log_channel_id": null,
    "guild_settings.report_channel_id": null,
    "guild_settings.ticket_transcript_channel_id": null,
    "guild_settings.ticket_transcripts_enabled": 1,
    "guild_ticket_panels.settings_json": "{}",
    "ticket_transcripts.requester_id": null,
    "guild_settings.moderation_roles_json": "{}",
    "guild_settings.moderation_settings_json": "{}",
    "guild_settings.language": "de",
    "guild_settings.timezone": null,
    "team_positions.is_internal": 0,
    "team_positions.is_active": 1,
    "team_positions.editor_json": "{}",
    "dashboard_sessions.oauth_tokens": null,
    "dashboard_sessions.guilds_synced_at": 0,
  };
  const sourceDatabase = new DatabaseSync(resolve(sourcePath));
  const migrated = {};

  try {
    sourceDatabase.exec("BEGIN");
    for (const [table, columns] of Object.entries(migrationTables)) {
      const exists = sourceDatabase
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table);
      if (!exists) {
        if (
          table === "guild_ticket_settings" ||
          table === "temporary_bans" ||
          table === "guild_ticket_rating_settings" ||
          table === "ticket_ratings" ||
          table.startsWith("guild_team_") ||
          table.startsWith("team_") ||
          table === "moderation_activity"
        ) {
          migrated[table] = 0;
          continue;
        }
        throw new Error(`Die SQLite-Tabelle "${table}" fehlt; Migration abgebrochen.`);
      }

      const sourceColumns = new Set(
        sourceDatabase.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name),
      );
      const missingColumns = columns.filter((column) =>
        !sourceColumns.has(column) && !Object.hasOwn(legacyDefaults, `${table}.${column}`),
      );
      if (missingColumns.length) {
        throw new Error(`In der SQLite-Tabelle "${table}" fehlen Spalten: ${missingColumns.join(", ")}.`);
      }

      const rows = sourceDatabase.prepare(`SELECT * FROM "${table}"`).all();
      const placeholders = columns.map(() => "?").join(", ");
      const assignments = columns
        .filter((column) => !migrationPrimaryKeys[table].includes(column))
        .map((column) => `\`${column}\` = VALUES(\`${column}\`)`)
        .join(", ");
      const statement = `
        INSERT INTO \`${table}\` (${columns.map((column) => `\`${column}\``).join(", ")})
        VALUES (${placeholders})
        ON DUPLICATE KEY UPDATE ${assignments}
      `;

      await withTransaction(async (connection) => {
        for (const row of rows) {
          const values = columns.map((column) =>
            sourceColumns.has(column)
              ? row[column]
              : legacyDefaults[`${table}.${column}`],
          );
          await execute(statement, values, connection);
        }
      });
      migrated[table] = rows.length;
    }
    sourceDatabase.exec("COMMIT");
    return migrated;
  } catch (error) {
    sourceDatabase.exec("ROLLBACK");
    throw error;
  } finally {
    sourceDatabase.close();
  }
}

export async function checkDatabaseConnection() {
  await selectOne("SELECT 1");
}

const transientDatabaseErrorCodes = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "PROTOCOL_CONNECTION_LOST",
]);

async function executeCleanupStatement(sql, now) {
  try {
    return await execute(sql, [now]);
  } catch (error) {
    if (!transientDatabaseErrorCodes.has(error.code)) throw error;
    console.warn("[Database] Kurzzeitiger Verbindungsfehler bei der Auth-Datenbereinigung; wiederhole den Versuch.");
    await new Promise((resolve) => setTimeout(resolve, 250));
    return execute(sql, [now]);
  }
}

export async function cleanupExpiredAuthData(now = Date.now()) {
  await executeCleanupStatement("DELETE FROM dashboard_sessions WHERE expires_at <= ?", now);
  await executeCleanupStatement("DELETE FROM oauth_states WHERE expires_at <= ?", now);
}

let lastAuthDataCleanup = 0;
async function maybeCleanupExpiredAuthData() {
  const now = Date.now();
  if (now - lastAuthDataCleanup < 15 * 60 * 1000) return;
  await cleanupExpiredAuthData(now);
  lastAuthDataCleanup = now;
}

await cleanupExpiredAuthData();

if (!useMysql) {
  const authDataCleanupTimer = setInterval(() => {
    void cleanupExpiredAuthData().catch((error) => {
      console.error("[Database] Abgelaufene Authentifizierungsdaten konnten nicht bereinigt werden:", error);
    });
  }, 15 * 60 * 1000);
  authDataCleanupTimer.unref();
}

export async function getGuildSettings(guildId) {
  const row = await selectOne("SELECT * FROM guild_settings WHERE guild_id = ?", [guildId]);

  if (!row) {
    return {
      welcome_enabled: false,
      welcome_channel_id: null,
      welcome_message: "👋 Willkommen {user}!",
      leave_enabled: false,
      leave_channel_id: null,
      leave_message: "😢 {user} hat den Server verlassen.",
      log_channel_id: null,
      report_channel_id: null,
      ticket_transcript_channel_id: null,
      ticket_transcripts_enabled: true,
      moderation_roles: {},
      moderation_settings: { ...defaultModerationSettings },
      modules: {},
      language: "de",
      timezone: null,
    };
  }

  return {
    welcome_enabled: Boolean(row.welcome_enabled),
    welcome_channel_id: row.welcome_channel_id,
    welcome_message: row.welcome_message,
    leave_enabled: Boolean(row.leave_enabled),
    leave_channel_id: row.leave_channel_id,
    leave_message: row.leave_message,
    log_channel_id: row.log_channel_id,
    report_channel_id: row.report_channel_id,
    ticket_transcript_channel_id: row.ticket_transcript_channel_id,
    ticket_transcripts_enabled: row.ticket_transcripts_enabled === undefined ? true : Boolean(row.ticket_transcripts_enabled),
    moderation_roles: JSON.parse(row.moderation_roles_json || "{}"),
    moderation_settings: parseModerationSettings(row.moderation_settings_json),
    modules: JSON.parse(row.modules_json),
    language: row.language || "de",
    timezone: row.timezone || null,
  };
}

export async function getGuildTicketSettings(guildId) {
  const row = await selectOne(
    "SELECT category_id, support_role_id, panel_channel_id FROM guild_ticket_settings WHERE guild_id = ?",
    [guildId],
  );
  return {
    category_id: row?.category_id ?? null,
    support_role_id: row?.support_role_id ?? null,
    panel_channel_id: row?.panel_channel_id ?? null,
  };
}

export async function saveGuildTicketSettings(guildId, settings) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_ticket_settings (guild_id, category_id, support_role_id, panel_channel_id)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        category_id = VALUES(category_id),
        support_role_id = VALUES(support_role_id),
        panel_channel_id = VALUES(panel_channel_id)
    `, [guildId, settings.category_id, settings.support_role_id, settings.panel_channel_id]);
    return;
  }

  await execute(`
    INSERT INTO guild_ticket_settings (guild_id, category_id, support_role_id, panel_channel_id)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      category_id = excluded.category_id,
      support_role_id = excluded.support_role_id,
      panel_channel_id = excluded.panel_channel_id,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, settings.category_id, settings.support_role_id, settings.panel_channel_id]);
}

export async function getGuildTicketPanels(guildId) {
  return selectMany(
    `SELECT panel_id, guild_id, name, category_id, support_role_id, panel_channel_id, message_id, settings_json
     FROM guild_ticket_panels WHERE guild_id = ? ORDER BY updated_at ASC, panel_id ASC`,
    [guildId],
  );
}

// Alle Ticket-Kategorien der Panels als Auswahl: Wert "<panelId>:<kategorieId>", Name "Kategorie (Panel)".
export async function getGuildTicketCategoryOptions(guildId) {
  const panels = await getGuildTicketPanels(guildId);
  return panels.flatMap((panel) => {
    let settings = {};
    try { settings = JSON.parse(panel.settings_json || "{}"); } catch { settings = {}; }
    const categories = Array.isArray(settings.categories) ? settings.categories : [];
    return categories
      .filter((category) => typeof category?.id === "string" && typeof category?.name === "string" && category.name.trim())
      .map((category) => ({ id: `${panel.panel_id}:${category.id}`, name: `${category.name.trim()} (${panel.name})` }));
  });
}

export async function saveGuildTicketPanel(guildId, panel) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_ticket_panels (
        panel_id, guild_id, name, category_id, support_role_id, panel_channel_id, message_id, settings_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        name = VALUES(name),
        category_id = VALUES(category_id),
        support_role_id = VALUES(support_role_id),
        panel_channel_id = VALUES(panel_channel_id),
        message_id = VALUES(message_id),
        settings_json = VALUES(settings_json)
    `, [
      panel.panel_id,
      guildId,
      panel.name,
      panel.category_id,
      panel.support_role_id,
      panel.panel_channel_id,
      panel.message_id ?? null,
      JSON.stringify(panel.settings || {}),
    ]);
    return;
  }

  await execute(`
    INSERT INTO guild_ticket_panels (
      panel_id, guild_id, name, category_id, support_role_id, panel_channel_id, message_id, settings_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(panel_id) DO UPDATE SET
      name = excluded.name,
      category_id = excluded.category_id,
      support_role_id = excluded.support_role_id,
      panel_channel_id = excluded.panel_channel_id,
      message_id = excluded.message_id,
      settings_json = excluded.settings_json,
      updated_at = CURRENT_TIMESTAMP
  `, [
    panel.panel_id,
    guildId,
    panel.name,
    panel.category_id,
    panel.support_role_id,
    panel.panel_channel_id,
    panel.message_id ?? null,
    JSON.stringify(panel.settings || {}),
  ]);
}

export async function deleteGuildTicketPanel(guildId, panelId) {
  await execute("DELETE FROM guild_ticket_panels WHERE guild_id = ? AND panel_id = ?", [guildId, panelId]);
}

export async function saveTicketTranscript(transcript) {
  await execute(`
    INSERT INTO ticket_transcripts (
      transcript_id, guild_id, channel_id, requester_id, ticket_name, closed_reason, html
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `, [
    transcript.transcriptId,
    transcript.guildId,
    transcript.channelId,
    transcript.requesterId || null,
    transcript.ticketName,
    transcript.closedReason,
    transcript.html,
  ]);
}

export async function getTicketTranscript(transcriptId) {
  return selectOne(
    `SELECT transcript_id, guild_id, requester_id, ticket_name, closed_reason, html, created_at
     FROM ticket_transcripts WHERE transcript_id = ?`,
    [transcriptId],
  );
}

export async function getTicketTranscriptForRating(transcriptId) {
  return selectOne(
    `SELECT transcript_id, guild_id, requester_id, ticket_name
     FROM ticket_transcripts WHERE transcript_id = ?`,
    [transcriptId],
  );
}

export async function getGuildTicketTranscripts(guildId, limit = 100) {
  return selectMany(`
    SELECT transcript_id, channel_id, requester_id, ticket_name, closed_reason, created_at
    FROM ticket_transcripts
    WHERE guild_id = ?
    ORDER BY created_at DESC
    LIMIT ?
  `, [guildId, limit]);
}

export async function getGuildTicketRatingSettings(guildId) {
  const row = await selectOne(
    "SELECT enabled, question, channel_id FROM guild_ticket_rating_settings WHERE guild_id = ?",
    [guildId],
  );
  return {
    enabled: Boolean(row?.enabled),
    question: row?.question || "Wie zufrieden bist du mit unserem Support?",
    channel_id: row?.channel_id || null,
  };
}

export async function saveGuildTicketRatingSettings(guildId, settings) {
  const values = [guildId, settings.enabled ? 1 : 0, settings.question, settings.channelId || null];
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_ticket_rating_settings (guild_id, enabled, question, channel_id)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), question = VALUES(question),
        channel_id = VALUES(channel_id)
    `, values);
    return;
  }
  await execute(`
    INSERT INTO guild_ticket_rating_settings (guild_id, enabled, question, channel_id)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET enabled = excluded.enabled,
      question = excluded.question, channel_id = excluded.channel_id,
      updated_at = CURRENT_TIMESTAMP
  `, values);
}

export async function saveTicketRating({ transcriptId, guildId, userId, rating }) {
  const values = [transcriptId, guildId, userId, rating];
  const result = await execute(mysqlPool
    ? `INSERT IGNORE INTO ticket_ratings (transcript_id, guild_id, user_id, rating)
       VALUES (?, ?, ?, ?)`
    : `INSERT OR IGNORE INTO ticket_ratings (transcript_id, guild_id, user_id, rating)
       VALUES (?, ?, ?, ?)`, values);
  return mysqlPool ? result.affectedRows > 0 : result.changes > 0;
}

export async function getGuildTicketRatingSummary(guildId) {
  const totals = await selectOne(
    "SELECT COUNT(*) AS count, AVG(rating) AS average FROM ticket_ratings WHERE guild_id = ?",
    [guildId],
  );
  const ratings = await selectMany(`
    SELECT r.transcript_id, r.user_id, r.rating, r.created_at, t.ticket_name
    FROM ticket_ratings r
    LEFT JOIN ticket_transcripts t ON t.transcript_id = r.transcript_id
    WHERE r.guild_id = ?
    ORDER BY r.created_at DESC
    LIMIT 100
  `, [guildId]);
  return {
    count: Number(totals?.count || 0),
    average: Number(totals?.average || 0),
    ratings,
  };
}

export async function getGuildTeamConfig(guildId) {
  const row = await selectOne(
    "SELECT lead_role_ids_json, rank_role_ids_json FROM guild_team_config WHERE guild_id = ?",
    [guildId],
  );
  return {
    leadRoleIds: JSON.parse(row?.lead_role_ids_json || "[]"),
    rankRoleIds: JSON.parse(row?.rank_role_ids_json || "[]"),
  };
}

export async function saveGuildTeamConfig(guildId, leadRoleIds, rankRoleIds) {
  const values = [guildId, JSON.stringify(leadRoleIds), JSON.stringify(rankRoleIds)];
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_team_config (guild_id, lead_role_ids_json, rank_role_ids_json, profile_json)
      VALUES (?, ?, ?, '{}')
      ON DUPLICATE KEY UPDATE
        lead_role_ids_json = VALUES(lead_role_ids_json),
        rank_role_ids_json = VALUES(rank_role_ids_json)
    `, values);
    return;
  }
  await execute(`
    INSERT INTO guild_team_config (guild_id, lead_role_ids_json, rank_role_ids_json)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      lead_role_ids_json = excluded.lead_role_ids_json,
      rank_role_ids_json = excluded.rank_role_ids_json,
      updated_at = CURRENT_TIMESTAMP
  `, values);
}

const sanitizeTeamProfile = (profile) => {
  const source = profile && typeof profile === "object" && !Array.isArray(profile) ? profile : {};
  const text = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const image = (value) =>
    typeof value === "string" && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)
      ? value
      : "";
  return {
    name: text(source.name, 60),
    teamRoleId: typeof source.teamRoleId === "string" && /^\d{17,20}$/.test(source.teamRoleId) ? source.teamRoleId : "",
    description: text(source.description, 255),
    color: typeof source.color === "string" && /^#[0-9a-fA-F]{6}$/.test(source.color) ? source.color.toLowerCase() : "",
    logo: image(source.logo),
    banner: image(source.banner),
    favicon: image(source.favicon),
  };
};

// Rollen-Konfiguration aller Server auf einmal (für die Teams-Übersicht): Map guildId -> { leadRoleIds, rankRoleIds }.
export async function getAllGuildTeamConfigs() {
  const rows = await selectMany("SELECT guild_id, lead_role_ids_json, rank_role_ids_json FROM guild_team_config");
  const parse = (value) => {
    try {
      const list = JSON.parse(value || "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  return new Map(rows.map((row) => [row.guild_id, {
    leadRoleIds: parse(row.lead_role_ids_json),
    rankRoleIds: parse(row.rank_role_ids_json),
  }]));
}

// Team-Namen aus den Profilen der angegebenen Server: Map guildId -> Name (nur gesetzte Namen).
export async function getGuildTeamProfileNames(guildIds) {
  const names = new Map();
  for (const guildId of guildIds) {
    const row = await selectOne("SELECT profile_json FROM guild_team_config WHERE guild_id = ?", [guildId]);
    try {
      const name = JSON.parse(row?.profile_json || "{}").name;
      if (typeof name === "string" && name.trim()) names.set(guildId, name.trim().slice(0, 60));
    } catch { /* ungültiges Profil: Standardname verwenden */ }
  }
  return names;
}

export async function getGuildTeamProfile(guildId) {
  const row = await selectOne(
    "SELECT profile_json FROM guild_team_config WHERE guild_id = ?",
    [guildId],
  );
  let parsed = {};
  if (row?.profile_json) {
    try {
      parsed = JSON.parse(row.profile_json);
    } catch {
      parsed = {};
    }
  }
  return sanitizeTeamProfile(parsed);
}

export async function saveGuildTeamProfile(guildId, profile) {
  const clean = sanitizeTeamProfile(profile);
  const values = [guildId, JSON.stringify(clean)];
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_team_config (guild_id, lead_role_ids_json, rank_role_ids_json, profile_json)
      VALUES (?, '[]', '[]', ?)
      ON DUPLICATE KEY UPDATE profile_json = VALUES(profile_json)
    `, values);
    return clean;
  }
  await execute(`
    INSERT INTO guild_team_config (guild_id, lead_role_ids_json, rank_role_ids_json, profile_json)
    VALUES (?, '[]', '[]', ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      profile_json = excluded.profile_json,
      updated_at = CURRENT_TIMESTAMP
  `, values);
  return clean;
}

export async function getGuildTeamCareerSettings(guildId) {
  const row = await selectOne(
    "SELECT settings_json FROM guild_team_career_settings WHERE guild_id = ?",
    [guildId],
  );
  if (!row?.settings_json) return { groups: [], careers: [] };
  try {
    const parsed = JSON.parse(row.settings_json);
    return {
      groups: Array.isArray(parsed.groups) ? parsed.groups : [],
      careers: Array.isArray(parsed.careers) ? parsed.careers : [],
    };
  } catch {
    return { groups: [], careers: [] };
  }
}

export async function saveGuildTeamCareerSettings(guildId, settings) {
  const serialized = JSON.stringify({
    groups: settings.groups,
    careers: settings.careers,
  });
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_team_career_settings (guild_id, settings_json)
      VALUES (?, ?)
      ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json)
    `, [guildId, serialized]);
    return;
  }
  await execute(`
    INSERT INTO guild_team_career_settings (guild_id, settings_json)
    VALUES (?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      settings_json = excluded.settings_json,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, serialized]);
}

const defaultTeamRankSettings = {
  removeLogChannelId: "",
  rankLogChannelId: "",
  removeOldRankRole: true,
  removeAllTeamRoles: false,
  nicknameFormat: "%prefix% | %name%",
};

const sanitizeTeamRankSettings = (settings) => {
  const source = settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {};
  const channelId = (value) => (typeof value === "string" && /^\d{17,20}$/.test(value) ? value : "");
  const format = typeof source.nicknameFormat === "string" ? source.nicknameFormat.trim().slice(0, 80) : "";
  return {
    removeLogChannelId: channelId(source.removeLogChannelId),
    rankLogChannelId: channelId(source.rankLogChannelId),
    removeOldRankRole: typeof source.removeOldRankRole === "boolean" ? source.removeOldRankRole : defaultTeamRankSettings.removeOldRankRole,
    removeAllTeamRoles: typeof source.removeAllTeamRoles === "boolean" ? source.removeAllTeamRoles : defaultTeamRankSettings.removeAllTeamRoles,
    nicknameFormat: format || defaultTeamRankSettings.nicknameFormat,
  };
};

export async function getGuildTeamRankSettings(guildId) {
  const row = await selectOne(
    "SELECT settings_json FROM guild_team_rank_settings WHERE guild_id = ?",
    [guildId],
  );
  if (!row?.settings_json) return { ...defaultTeamRankSettings };
  try {
    return sanitizeTeamRankSettings(JSON.parse(row.settings_json));
  } catch {
    return { ...defaultTeamRankSettings };
  }
}

export async function saveGuildTeamRankSettings(guildId, settings) {
  const clean = sanitizeTeamRankSettings(settings);
  const serialized = JSON.stringify(clean);
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_team_rank_settings (guild_id, settings_json)
      VALUES (?, ?)
      ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json)
    `, [guildId, serialized]);
    return clean;
  }
  await execute(`
    INSERT INTO guild_team_rank_settings (guild_id, settings_json)
    VALUES (?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      settings_json = excluded.settings_json,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, serialized]);
  return clean;
}

const defaultTeamCalendarSettings = {
  defaultAccept: true,
  groups: true,
};

const sanitizeTeamCalendarSettings = (settings) => {
  const source = settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {};
  return {
    defaultAccept: typeof source.defaultAccept === "boolean" ? source.defaultAccept : defaultTeamCalendarSettings.defaultAccept,
    groups: typeof source.groups === "boolean" ? source.groups : defaultTeamCalendarSettings.groups,
  };
};

export async function getGuildTeamCalendarSettings(guildId) {
  const row = await selectOne(
    "SELECT settings_json FROM guild_team_calendar_settings WHERE guild_id = ?",
    [guildId],
  );
  if (!row?.settings_json) return { ...defaultTeamCalendarSettings };
  try {
    return sanitizeTeamCalendarSettings(JSON.parse(row.settings_json));
  } catch {
    return { ...defaultTeamCalendarSettings };
  }
}

export async function saveGuildTeamCalendarSettings(guildId, settings) {
  const clean = sanitizeTeamCalendarSettings(settings);
  const serialized = JSON.stringify(clean);
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_team_calendar_settings (guild_id, settings_json)
      VALUES (?, ?)
      ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json)
    `, [guildId, serialized]);
    return clean;
  }
  await execute(`
    INSERT INTO guild_team_calendar_settings (guild_id, settings_json)
    VALUES (?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      settings_json = excluded.settings_json,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, serialized]);
  return clean;
}

export async function getGuildTeamFeatureSettings(guildId, featureKey) {
  const row = await selectOne(
    "SELECT settings_json FROM guild_team_feature_settings WHERE guild_id = ? AND feature_key = ?",
    [guildId, featureKey],
  );
  if (!row?.settings_json) return null;
  try {
    return JSON.parse(row.settings_json);
  } catch {
    return null;
  }
}

export async function saveGuildTeamFeatureSettings(guildId, featureKey, settings) {
  const serialized = JSON.stringify(settings ?? {});
  const values = [guildId, featureKey, serialized];
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_team_feature_settings (guild_id, feature_key, settings_json)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json)
    `, values);
    return settings ?? {};
  }
  await execute(`
    INSERT INTO guild_team_feature_settings (guild_id, feature_key, settings_json)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id, feature_key) DO UPDATE SET
      settings_json = excluded.settings_json,
      updated_at = CURRENT_TIMESTAMP
  `, values);
  return settings ?? {};
}

export async function getGuildTeamFeatures(guildId) {
  const rows = await selectMany(
    "SELECT feature_key, enabled FROM guild_team_features WHERE guild_id = ?",
    [guildId],
  );
  return Object.fromEntries(rows.map((row) => [row.feature_key, Boolean(row.enabled)]));
}

export async function setGuildTeamFeature(guildId, featureKey, enabled) {
  const values = [guildId, featureKey, enabled ? 1 : 0];
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_team_features (guild_id, feature_key, enabled)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)
    `, values);
    return;
  }
  await execute(`
    INSERT INTO guild_team_features (guild_id, feature_key, enabled)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id, feature_key) DO UPDATE SET
      enabled = excluded.enabled,
      updated_at = CURRENT_TIMESTAMP
  `, values);
}

export async function getGuildTeamDomains(guildId) {
  const row = await selectOne(
    "SELECT dashboard_host, applications_host FROM guild_team_domains WHERE guild_id = ?",
    [guildId],
  );
  return { dashboardHost: row?.dashboard_host || "", applicationsHost: row?.applications_host || "" };
}

export async function saveGuildTeamDomains(guildId, dashboardHost, applicationsHost) {
  const values = [guildId, dashboardHost, applicationsHost];
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_team_domains (guild_id, dashboard_host, applications_host)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE dashboard_host = VALUES(dashboard_host), applications_host = VALUES(applications_host)
    `, values);
    return;
  }
  await execute(`
    INSERT INTO guild_team_domains (guild_id, dashboard_host, applications_host)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      dashboard_host = excluded.dashboard_host,
      applications_host = excluded.applications_host,
      updated_at = CURRENT_TIMESTAMP
  `, values);
}

export async function getGuildTeamCustomLinks(guildId) {
  const row = await selectOne(
    "SELECT links_json FROM guild_team_custom_links WHERE guild_id = ?",
    [guildId],
  );
  try {
    const links = JSON.parse(row?.links_json || "[]");
    return Array.isArray(links) ? links : [];
  } catch {
    return [];
  }
}

export async function saveGuildTeamCustomLinks(guildId, links) {
  const serialized = JSON.stringify(links);
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_team_custom_links (guild_id, links_json)
      VALUES (?, ?)
      ON DUPLICATE KEY UPDATE links_json = VALUES(links_json)
    `, [guildId, serialized]);
    return;
  }
  await execute(`
    INSERT INTO guild_team_custom_links (guild_id, links_json)
    VALUES (?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      links_json = excluded.links_json,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, serialized]);
}

export async function getTeamMemberStatuses(guildId) {
  return selectMany(
    "SELECT user_id, status, note, updated_at FROM team_member_status WHERE guild_id = ?",
    [guildId],
  );
}

export async function setTeamMemberStatus(guildId, userId, status, note) {
  const values = [guildId, userId, status, note];
  if (mysqlPool) {
    await execute(`
      INSERT INTO team_member_status (guild_id, user_id, status, note)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE status = VALUES(status), note = VALUES(note)
    `, values);
    return;
  }
  await execute(`
    INSERT INTO team_member_status (guild_id, user_id, status, note)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET
      status = excluded.status,
      note = excluded.note,
      updated_at = CURRENT_TIMESTAMP
  `, values);
}

export async function getTeamAbsenceRequests(guildId, userId = null) {
  const whereUser = userId ? " AND user_id = ?" : "";
  return selectMany(`
    SELECT request_id, guild_id, user_id, start_date, end_date, reason, status,
      reviewed_by, review_note, created_at, updated_at
    FROM team_absence_requests
    WHERE guild_id = ?${whereUser}
    ORDER BY start_date ASC, created_at DESC
  `, userId ? [guildId, userId] : [guildId]);
}

export async function createTeamAbsenceRequest(request) {
  await execute(`
    INSERT INTO team_absence_requests (
      request_id, guild_id, user_id, start_date, end_date, reason
    ) VALUES (?, ?, ?, ?, ?, ?)
  `, [
    request.requestId,
    request.guildId,
    request.userId,
    request.startDate,
    request.endDate,
    request.reason,
  ]);
}

export async function reviewTeamAbsenceRequest(guildId, requestId, status, reviewerId, note) {
  const result = await execute(`
    UPDATE team_absence_requests
    SET status = ?, reviewed_by = ?, review_note = ?, updated_at = CURRENT_TIMESTAMP
    WHERE guild_id = ? AND request_id = ? AND status = 'pending'
  `, [status, reviewerId, note, guildId, requestId]);
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function getTeamPositions(guildId, openOnly = false) {
  return selectMany(`
    SELECT position_id, guild_id, title, description, rank_role_id, is_open, is_internal, is_active, editor_json, created_by, created_at
    FROM team_positions
    WHERE guild_id = ?${openOnly ? " AND is_open = 1" : ""}
    ORDER BY created_at DESC
  `, [guildId]);
}

export async function getTeamWorkspaceItems(guildId, itemType = null, createdBy = null) {
  const clauses = ["guild_id = ?"];
  const values = [guildId];
  if (itemType) { clauses.push("item_type = ?"); values.push(itemType); }
  if (createdBy) { clauses.push("created_by = ?"); values.push(createdBy); }
  const rows = await selectMany(`
    SELECT workspace_item_id, guild_id, item_type, created_by, is_anonymous,
      title, body, status, start_at, end_at, metadata_json, created_at, updated_at
    FROM team_workspace_items
    WHERE ${clauses.join(" AND ")}
    ORDER BY COALESCE(start_at, created_at) DESC, created_at DESC
    LIMIT 500
  `, values);
  return rows.map((row) => {
    let metadata = {};
    try { metadata = JSON.parse(row.metadata_json || "{}"); } catch { metadata = {}; }
    return { ...row, is_anonymous: Boolean(row.is_anonymous), metadata };
  });
}

// MySQL erwartet für DateTime-Spalten das Format "YYYY-MM-DD HH:MM:SS",
// SQLite speichert den ISO-ähnlichen String mit "T". Wanduhrzeit bleibt unverändert.
function toSqlDateTime(value) {
  if (!value) return null;
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const normalized = `${match[1]} ${match[2]}:${match[3] || "00"}`;
  return mysqlPool ? normalized : normalized.replace(" ", "T");
}

export async function createTeamWorkspaceItem(item) {
  await execute(`
    INSERT INTO team_workspace_items (
      workspace_item_id, guild_id, item_type, created_by, is_anonymous,
      title, body, status, start_at, end_at, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    item.id, item.guildId, item.type, item.createdBy || null, item.isAnonymous ? 1 : 0,
    item.title || "", item.body || "", item.status || "open", toSqlDateTime(item.startAt),
    toSqlDateTime(item.endAt), JSON.stringify(item.metadata || {}),
  ]);
}

export async function updateTeamWorkspaceItem(guildId, itemId, updates) {
  const result = await execute(`
    UPDATE team_workspace_items SET title = ?, body = ?, status = ?, start_at = ?, end_at = ?,
      metadata_json = ?, updated_at = CURRENT_TIMESTAMP
    WHERE guild_id = ? AND workspace_item_id = ?
  `, [updates.title || "", updates.body || "", updates.status || "open", toSqlDateTime(updates.startAt),
    toSqlDateTime(updates.endAt), JSON.stringify(updates.metadata || {}), guildId, itemId]);
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function deleteTeamWorkspaceItem(guildId, itemId) {
  const result = await execute("DELETE FROM team_workspace_items WHERE guild_id = ? AND workspace_item_id = ?", [guildId, itemId]);
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function getTeamPosition(guildId, positionId) {
  return selectOne(
    `SELECT position_id, guild_id, title, description, rank_role_id, is_open, is_internal, is_active, editor_json, created_by, created_at
     FROM team_positions WHERE guild_id = ? AND position_id = ?`,
    [guildId, positionId],
  );
}

export async function saveTeamPosition(position) {
  const values = [
    position.positionId,
    position.guildId,
    position.title,
    position.description,
    position.rankRoleId || null,
    position.isInternal ? 1 : 0,
    position.isActive === false ? 0 : 1,
    JSON.stringify(position.editor || {}),
    position.createdBy,
  ];
  if (mysqlPool) {
    await execute(`
      INSERT INTO team_positions (position_id, guild_id, title, description, rank_role_id, is_internal, is_active, editor_json, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        title = VALUES(title),
        description = VALUES(description),
        rank_role_id = VALUES(rank_role_id),
        is_internal = VALUES(is_internal),
        is_active = VALUES(is_active),
        editor_json = VALUES(editor_json),
        is_open = 1
    `, values);
    return;
  }
  await execute(`
    INSERT INTO team_positions (position_id, guild_id, title, description, rank_role_id, is_internal, is_active, editor_json, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(position_id) DO UPDATE SET
      title = excluded.title,
      description = excluded.description,
      rank_role_id = excluded.rank_role_id,
      is_internal = excluded.is_internal,
      is_active = excluded.is_active,
      editor_json = excluded.editor_json,
      is_open = 1,
      updated_at = CURRENT_TIMESTAMP
  `, values);
}

export async function closeTeamPosition(guildId, positionId) {
  await execute(
    "UPDATE team_positions SET is_open = 0 WHERE guild_id = ? AND position_id = ?",
    [guildId, positionId],
  );
}

export async function updateTeamPosition(guildId, positionId, isOpen, isInternal, isActive) {
  const result = await execute(
    "UPDATE team_positions SET is_open = ?, is_internal = ?, is_active = ? WHERE guild_id = ? AND position_id = ?",
    [isOpen ? 1 : 0, isInternal ? 1 : 0, isActive ? 1 : 0, guildId, positionId],
  );
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function saveTeamPositionEditor(guildId, positionId, data) {
  const result = await execute(`
    UPDATE team_positions
    SET title = ?, description = ?, rank_role_id = ?, is_open = ?,
      is_internal = ?, is_active = ?, editor_json = ?, updated_at = CURRENT_TIMESTAMP
    WHERE guild_id = ? AND position_id = ?
  `, [
    data.title,
    data.description,
    data.rankRoleId || null,
    data.isOpen ? 1 : 0,
    data.isInternal ? 1 : 0,
    data.isActive ? 1 : 0,
    JSON.stringify(data.editor),
    guildId,
    positionId,
  ]);
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function deleteTeamPosition(guildId, positionId) {
  const result = await execute(`
    DELETE FROM team_positions
    WHERE guild_id = ? AND position_id = ?
      AND NOT EXISTS (
        SELECT 1 FROM team_applications
        WHERE team_applications.guild_id = team_positions.guild_id
          AND team_applications.position_id = team_positions.position_id
      )
  `, [guildId, positionId]);
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function createTeamApplication(application) {
  await execute(`
    INSERT INTO team_applications (
      application_id, guild_id, position_id, user_id, message, review_note
    ) VALUES (?, ?, ?, ?, ?, '')
  `, [
    application.applicationId,
    application.guildId,
    application.positionId,
    application.userId,
    application.message,
  ]);
}

export async function getTeamApplications(guildId) {
  return selectMany(`
    SELECT application_id, position_id, user_id, message, status, reviewer_id,
      review_note, created_at, updated_at
    FROM team_applications
    WHERE guild_id = ?
    ORDER BY created_at DESC
  `, [guildId]);
}

export async function reviewTeamApplication(guildId, applicationId, status, reviewerId, reviewNote) {
  const result = await execute(`
    UPDATE team_applications
    SET status = ?, reviewer_id = ?, review_note = ?, updated_at = CURRENT_TIMESTAMP
    WHERE guild_id = ? AND application_id = ? AND status = 'pending'
  `, [status, reviewerId, reviewNote, guildId, applicationId]);
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function claimTeamApplicationReview(guildId, applicationId, reviewerId) {
  const result = await execute(`
    UPDATE team_applications
    SET status = 'processing', reviewer_id = ?, updated_at = CURRENT_TIMESTAMP
    WHERE guild_id = ? AND application_id = ? AND status = 'pending'
  `, [reviewerId, guildId, applicationId]);
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function finishTeamApplicationReview(guildId, applicationId, status, reviewerId, reviewNote) {
  const result = await execute(`
    UPDATE team_applications
    SET status = ?, reviewer_id = ?, review_note = ?, updated_at = CURRENT_TIMESTAMP
    WHERE guild_id = ? AND application_id = ? AND status = 'processing' AND reviewer_id = ?
  `, [status, reviewerId, reviewNote, guildId, applicationId, reviewerId]);
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function releaseTeamApplicationReview(guildId, applicationId, reviewerId) {
  const result = await execute(`
    UPDATE team_applications
    SET status = 'pending', reviewer_id = NULL, review_note = '', updated_at = CURRENT_TIMESTAMP
    WHERE guild_id = ? AND application_id = ? AND status = 'processing' AND reviewer_id = ?
  `, [guildId, applicationId, reviewerId]);
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function resetStaleTeamApplicationReviews(guildId) {
  const result = await execute(mysqlPool
    ? `UPDATE team_applications
       SET status = 'pending', reviewer_id = NULL, review_note = ''
       WHERE guild_id = ? AND status = 'processing'
         AND updated_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 15 MINUTE)`
    : `UPDATE team_applications
       SET status = 'pending', reviewer_id = NULL, review_note = ''
       WHERE guild_id = ? AND status = 'processing'
         AND updated_at < datetime('now', '-15 minutes')`,
  [guildId]);
  return mysqlPool ? result.affectedRows : result.changes;
}

export async function getTeamProbations(guildId, userId = null) {
  const whereUser = userId ? " AND user_id = ?" : "";
  const parameters = userId ? [guildId, userId] : [guildId];
  return selectMany(`
    SELECT probation_id, guild_id, user_id, start_date, end_date, status,
      decision_note, created_by, reviewed_by, created_at, updated_at
    FROM team_probations
    WHERE guild_id = ?${whereUser}
    ORDER BY end_date ASC, created_at DESC
  `, parameters);
}

export async function createTeamProbation(probation) {
  await execute(`
    INSERT INTO team_probations (
      probation_id, guild_id, user_id, start_date, end_date, decision_note, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `, [
    probation.probationId,
    probation.guildId,
    probation.userId,
    probation.startDate,
    probation.endDate,
    probation.note || "",
    probation.createdBy,
  ]);
}

export async function updateTeamProbation(guildId, probationId, status, reviewerId, note, endDate = null) {
  if (endDate) {
    await execute(`
      UPDATE team_probations
      SET end_date = ?, status = 'active', decision_note = ?, reviewed_by = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE guild_id = ? AND probation_id = ? AND status IN ('active', 'decision_pending')
    `, [endDate, note, reviewerId, guildId, probationId]);
    return;
  }
  await execute(`
    UPDATE team_probations
    SET status = ?, decision_note = ?, reviewed_by = ?, updated_at = CURRENT_TIMESTAMP
    WHERE guild_id = ? AND probation_id = ? AND status IN ('active', 'decision_pending')
  `, [status, note, reviewerId, guildId, probationId]);
}

export async function getTeamTicketAssignments(guildId) {
  return selectMany(`
    SELECT ticket_channel_id, user_id, assigned_by, updated_at
    FROM team_ticket_assignments WHERE guild_id = ?
  `, [guildId]);
}

export async function setTeamTicketAssignment(guildId, channelId, userId, assignedBy) {
  const values = [guildId, channelId, userId, assignedBy];
  if (mysqlPool) {
    await execute(`
      INSERT INTO team_ticket_assignments (guild_id, ticket_channel_id, user_id, assigned_by)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), assigned_by = VALUES(assigned_by)
    `, values);
    return;
  }
  await execute(`
    INSERT INTO team_ticket_assignments (guild_id, ticket_channel_id, user_id, assigned_by)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, ticket_channel_id) DO UPDATE SET
      user_id = excluded.user_id,
      assigned_by = excluded.assigned_by,
      updated_at = CURRENT_TIMESTAMP
  `, values);
}

export async function recordModerationActivity(activity) {
  await execute(`
    INSERT INTO moderation_activity (guild_id, moderator_id, target_id, action, reason)
    VALUES (?, ?, ?, ?, ?)
  `, [
    activity.guildId,
    activity.moderatorId,
    activity.targetId || null,
    activity.action,
    activity.reason || "",
  ]);
}

export async function getModerationActivity(guildId, limit = 50) {
  return selectMany(`
    SELECT id, moderator_id, target_id, action, reason, created_at
    FROM moderation_activity
    WHERE guild_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `, [guildId, limit]);
}

// Rohdaten für die Aktivitäts-Übersicht im Team-Dashboard.
// `from` und `to` sind Kalendertage (YYYY-MM-DD), beide inklusive.
// Datumsgrenzen werden als "YYYY-MM-DD HH:MM:SS" übergeben, weil MySQL kein ISO-Format mit T/Z akzeptiert.
export async function getTeamActivityEntries(guildId, from, to) {
  const start = `${from} 00:00:00`;
  const end = `${to} 23:59:59`;
  const [moderation, tickets, voice] = await Promise.all([
    selectMany(`
      SELECT moderator_id AS user_id, created_at
      FROM moderation_activity
      WHERE guild_id = ? AND created_at >= ? AND created_at <= ?
    `, [guildId, start, end]),
    // Geschlossene Tickets zählen für das Teammitglied, dem sie zugewiesen waren.
    selectMany(`
      SELECT a.user_id AS user_id, t.created_at AS created_at
      FROM ticket_transcripts t
      INNER JOIN team_ticket_assignments a
        ON a.guild_id = t.guild_id AND a.ticket_channel_id = t.channel_id
      WHERE t.guild_id = ? AND t.created_at >= ? AND t.created_at <= ?
    `, [guildId, start, end]),
    selectMany(`
      SELECT supporter_id AS user_id, created_at
      FROM team_voice_support
      WHERE guild_id = ? AND created_at >= ? AND created_at <= ?
    `, [guildId, start, end]),
  ]);
  const dayOf = (value) => (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);
  return {
    moderation: moderation.map((row) => ({ userId: row.user_id, day: dayOf(row.created_at) })),
    tickets: tickets.map((row) => ({ userId: row.user_id, day: dayOf(row.created_at) })),
    voice: voice.map((row) => ({ userId: row.user_id, day: dayOf(row.created_at) })),
  };
}

// Ein Voice-Support-Fall: Ein Teammitglied und ein Nutzer sind gemeinsam im Support-Sprachkanal.
// Dasselbe Paar wird innerhalb von 30 Minuten nur einmal gezählt (z. B. bei erneutem Beitreten).
export async function recordTeamVoiceSupport({ guildId, supporterId, userId }, now = new Date()) {
  const since = new Date(now.getTime() - 30 * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
  const recent = await selectOne(`
    SELECT id FROM team_voice_support
    WHERE guild_id = ? AND supporter_id = ? AND user_id = ? AND created_at >= ?
    LIMIT 1
  `, [guildId, supporterId, userId, since]);
  if (recent) return false;
  await execute(`
    INSERT INTO team_voice_support (guild_id, supporter_id, user_id)
    VALUES (?, ?, ?)
  `, [guildId, supporterId, userId]);
  return true;
}

export async function setGuildModuleEnabled(guildId, moduleKey, enabled) {
  const { modules } = await getGuildSettings(guildId);
  const updatedModules = { ...modules, [moduleKey]: Boolean(enabled) };
  const serializedModules = JSON.stringify(updatedModules);
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_settings (
        guild_id, welcome_message, leave_message, modules_json
      ) VALUES (?, '👋 Willkommen {user}!', '😢 {user} hat den Server verlassen.', ?)
      ON DUPLICATE KEY UPDATE modules_json = VALUES(modules_json)
    `, [guildId, serializedModules]);
    return;
  }

  await execute(`
    INSERT INTO guild_settings (guild_id, modules_json)
    VALUES (?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      modules_json = excluded.modules_json,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, serializedModules]);
}

export async function setGuildTicketModuleEnabled(guildId, enabled) {
  return setGuildModuleEnabled(guildId, "tickets", enabled);
}

export async function saveGuildGeneralSettings(guildId, settings) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_settings (
        guild_id, language, timezone, welcome_message, leave_message, modules_json
      ) VALUES (?, ?, ?, '👋 Willkommen {user}!', '😢 {user} hat den Server verlassen.', '{}')
      ON DUPLICATE KEY UPDATE
        language = VALUES(language),
        timezone = VALUES(timezone)
    `, [guildId, settings.language, settings.timezone]);
    return;
  }

  await execute(`
    INSERT INTO guild_settings (guild_id, language, timezone, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(guild_id) DO UPDATE SET
      language = excluded.language,
      timezone = excluded.timezone,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, settings.language, settings.timezone]);
}

export async function saveGuildLogChannel(guildId, channelId) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_settings (guild_id, log_channel_id, welcome_message, leave_message, modules_json)
      VALUES (?, ?, '👋 Willkommen {user}!', '😢 {user} hat den Server verlassen.', '{}')
      ON DUPLICATE KEY UPDATE log_channel_id = VALUES(log_channel_id)
    `, [guildId, channelId]);
    return;
  }

  await execute(`
    INSERT INTO guild_settings (guild_id, log_channel_id, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(guild_id) DO UPDATE SET
      log_channel_id = excluded.log_channel_id,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, channelId]);
}

export async function saveGuildReportChannel(guildId, channelId) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_settings (
        guild_id, report_channel_id, welcome_message, leave_message, modules_json
      ) VALUES (?, ?, '👋 Willkommen {user}!', '😢 {user} hat den Server verlassen.', '{}')
      ON DUPLICATE KEY UPDATE report_channel_id = VALUES(report_channel_id)
    `, [guildId, channelId]);
    return;
  }

  await execute(`
    INSERT INTO guild_settings (guild_id, report_channel_id, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(guild_id) DO UPDATE SET
      report_channel_id = excluded.report_channel_id,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, channelId]);
}

export async function saveGuildTicketTranscriptChannel(guildId, channelId) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_settings (
        guild_id, ticket_transcript_channel_id, welcome_message, leave_message, modules_json
      ) VALUES (?, ?, '👋 Willkommen {user}!', '😢 {user} hat den Server verlassen.', '{}')
      ON DUPLICATE KEY UPDATE
        ticket_transcript_channel_id = VALUES(ticket_transcript_channel_id)
    `, [guildId, channelId]);
    return;
  }

  await execute(`
    INSERT INTO guild_settings (guild_id, ticket_transcript_channel_id, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(guild_id) DO UPDATE SET
      ticket_transcript_channel_id = excluded.ticket_transcript_channel_id,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, channelId]);
}

export async function saveGuildTicketTranscriptSettings(guildId, { enabled, channelId }) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_settings (
        guild_id, ticket_transcript_channel_id, ticket_transcripts_enabled, welcome_message, leave_message, modules_json
      ) VALUES (?, ?, ?, '👋 Willkommen {user}!', '😢 {user} hat den Server verlassen.', '{}')
      ON DUPLICATE KEY UPDATE
        ticket_transcript_channel_id = VALUES(ticket_transcript_channel_id),
        ticket_transcripts_enabled = VALUES(ticket_transcripts_enabled)
    `, [guildId, channelId || null, enabled ? 1 : 0]);
    return;
  }
  await execute(`
    INSERT INTO guild_settings (guild_id, ticket_transcript_channel_id, ticket_transcripts_enabled, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(guild_id) DO UPDATE SET
      ticket_transcript_channel_id = excluded.ticket_transcript_channel_id,
      ticket_transcripts_enabled = excluded.ticket_transcripts_enabled,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, channelId || null, enabled ? 1 : 0]);
}

export async function saveGuildModerationRoles(guildId, moderationRoles) {
  const serializedRoles = JSON.stringify(moderationRoles);
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_settings (
        guild_id, moderation_roles_json, welcome_message, leave_message, modules_json
      ) VALUES (?, ?, '👋 Willkommen {user}!', '😢 {user} hat den Server verlassen.', '{}')
      ON DUPLICATE KEY UPDATE moderation_roles_json = VALUES(moderation_roles_json)
    `, [guildId, serializedRoles]);
    return;
  }

  await execute(`
    INSERT INTO guild_settings (guild_id, moderation_roles_json, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(guild_id) DO UPDATE SET
      moderation_roles_json = excluded.moderation_roles_json,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, serializedRoles]);
}

export async function saveGuildModerationSettings(guildId, moderationSettings) {
  const serializedSettings = JSON.stringify(moderationSettings);
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_settings (
        guild_id, moderation_settings_json, welcome_message, leave_message, modules_json
      ) VALUES (?, ?, '👋 Willkommen {user}!', '😢 {user} hat den Server verlassen.', '{}')
      ON DUPLICATE KEY UPDATE moderation_settings_json = VALUES(moderation_settings_json)
    `, [guildId, serializedSettings]);
    return;
  }

  await execute(`
    INSERT INTO guild_settings (guild_id, moderation_settings_json, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(guild_id) DO UPDATE SET
      moderation_settings_json = excluded.moderation_settings_json,
      updated_at = CURRENT_TIMESTAMP
  `, [guildId, serializedSettings]);
}

export async function saveGuildSettings(guildId, settings) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO guild_settings (
        guild_id, welcome_enabled, welcome_channel_id, welcome_message,
        leave_enabled, leave_channel_id, leave_message, modules_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, '{}')
      ON DUPLICATE KEY UPDATE
        welcome_enabled = VALUES(welcome_enabled),
        welcome_channel_id = VALUES(welcome_channel_id),
        welcome_message = VALUES(welcome_message),
        leave_enabled = VALUES(leave_enabled),
        leave_channel_id = VALUES(leave_channel_id),
        leave_message = VALUES(leave_message)
    `, [
      guildId,
      Number(settings.welcome_enabled),
      settings.welcome_channel_id,
      settings.welcome_message,
      Number(settings.leave_enabled),
      settings.leave_channel_id,
      settings.leave_message,
    ]);
    return;
  }

  await execute(`
    INSERT INTO guild_settings (
      guild_id, welcome_enabled, welcome_channel_id, welcome_message,
      leave_enabled, leave_channel_id, leave_message, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(guild_id) DO UPDATE SET
      welcome_enabled = excluded.welcome_enabled,
      welcome_channel_id = excluded.welcome_channel_id,
      welcome_message = excluded.welcome_message,
      leave_enabled = excluded.leave_enabled,
      leave_channel_id = excluded.leave_channel_id,
      leave_message = excluded.leave_message,
      updated_at = CURRENT_TIMESTAMP
  `, [
    guildId,
    Number(settings.welcome_enabled),
    settings.welcome_channel_id,
    settings.welcome_message,
    Number(settings.leave_enabled),
    settings.leave_channel_id,
    settings.leave_message,
  ]);
}

export async function saveOAuthState(stateHash, kind, guildId, sessionHash, expiresAt) {
  await maybeCleanupExpiredAuthData();
  await execute(
    "INSERT INTO oauth_states (state_hash, kind, guild_id, session_hash, expires_at) VALUES (?, ?, ?, ?, ?)",
    [stateHash, kind, guildId, sessionHash, expiresAt],
  );
}

export async function consumeOAuthState(stateHash) {
  const state = await selectOne(
    "SELECT * FROM oauth_states WHERE state_hash = ? AND expires_at > ?",
    [stateHash, Date.now()],
  );
  await execute("DELETE FROM oauth_states WHERE state_hash = ?", [stateHash]);
  return state;
}

export async function saveSession(
  sessionHash,
  user,
  guilds,
  expiresAt,
  encryptedOAuthTokens = null,
  guildsSyncedAt = Date.now(),
) {
  await maybeCleanupExpiredAuthData();
  const username = user.global_name || user.username;
  const guildsJson = JSON.stringify(guilds);
  if (mysqlPool) {
    await execute(`
      INSERT INTO dashboard_sessions (
        session_hash, user_id, username, avatar, guilds_json, expires_at, oauth_tokens, guilds_synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        user_id = VALUES(user_id),
        username = VALUES(username),
        avatar = VALUES(avatar),
        guilds_json = VALUES(guilds_json),
        expires_at = VALUES(expires_at),
        oauth_tokens = VALUES(oauth_tokens),
        guilds_synced_at = VALUES(guilds_synced_at)
    `, [
      sessionHash,
      user.id,
      username,
      user.avatar,
      guildsJson,
      expiresAt,
      encryptedOAuthTokens,
      guildsSyncedAt,
    ]);
    return;
  }

  await execute(`
    INSERT OR REPLACE INTO dashboard_sessions
      (session_hash, user_id, username, avatar, guilds_json, expires_at, oauth_tokens, guilds_synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    sessionHash,
    user.id,
    username,
    user.avatar,
    guildsJson,
    expiresAt,
    encryptedOAuthTokens,
    guildsSyncedAt,
  ]);
}

export async function getSessionOAuthTokens(sessionHash) {
  const row = await selectOne(
    "SELECT oauth_tokens FROM dashboard_sessions WHERE session_hash = ? AND expires_at > ?",
    [sessionHash, Date.now()],
  );
  return row?.oauth_tokens ?? null;
}

export async function updateSessionOAuthTokens(sessionHash, encryptedOAuthTokens) {
  await execute(`
    UPDATE dashboard_sessions SET oauth_tokens = ?
    WHERE session_hash = ? AND expires_at > ?
  `, [encryptedOAuthTokens, sessionHash, Date.now()]);
}

export async function updateSessionGuilds(sessionHash, guilds, syncedAt, encryptedOAuthTokens = null) {
  await execute(`
    UPDATE dashboard_sessions
    SET guilds_json = ?,
      guilds_synced_at = ?,
      oauth_tokens = COALESCE(?, oauth_tokens)
    WHERE session_hash = ? AND expires_at > ?
  `, [JSON.stringify(guilds), syncedAt, encryptedOAuthTokens, sessionHash, Date.now()]);
}

export async function getSession(sessionHash) {
  await maybeCleanupExpiredAuthData();
  const row = await selectOne(
    "SELECT * FROM dashboard_sessions WHERE session_hash = ? AND expires_at > ?",
    [sessionHash, Date.now()],
  );
  if (!row) return null;

  return {
    sessionHash: row.session_hash,
    user: {
      id: row.user_id,
      username: row.username,
      avatar: row.avatar,
    },
    guilds: JSON.parse(row.guilds_json),
    guildsSyncedAt: Number(row.guilds_synced_at),
  };
}

export async function deleteSession(sessionHash) {
  await execute("DELETE FROM dashboard_sessions WHERE session_hash = ?", [sessionHash]);
}

export async function hasBotJoinedGuild(guildId) {
  return Boolean(await selectOne("SELECT 1 FROM bot_guilds WHERE guild_id = ?", [guildId]));
}

export async function getBotGuilds() {
  return selectMany("SELECT guild_id, name, icon FROM bot_guilds ORDER BY LOWER(name)");
}

export async function replaceBotGuilds(guilds) {
  await withTransaction(async (connection) => {
    await execute("DELETE FROM bot_guilds", [], connection);
    for (const guild of guilds) {
      await execute(
        "INSERT INTO bot_guilds (guild_id, name, icon) VALUES (?, ?, ?)",
        [guild.id, guild.name, guild.icon ?? null],
        connection,
      );
    }
  });
}

export async function recordBotHeartbeat(guildCount, checkedAt = Date.now(), version = null) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO bot_heartbeat (id, last_seen_at, guild_count, version)
      VALUES (1, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        last_seen_at = VALUES(last_seen_at),
        guild_count = VALUES(guild_count),
        version = COALESCE(VALUES(version), version)
    `, [checkedAt, guildCount, version]);
    return;
  }
  await execute(`
    INSERT INTO bot_heartbeat (id, last_seen_at, guild_count, version)
    VALUES (1, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      last_seen_at = excluded.last_seen_at,
      guild_count = excluded.guild_count,
      version = COALESCE(excluded.version, bot_heartbeat.version)
  `, [checkedAt, guildCount, version]);
}

export async function getBotHeartbeat() {
  return await selectOne(
    "SELECT last_seen_at AS lastSeenAt, guild_count AS guildCount, version FROM bot_heartbeat WHERE id = 1",
  );
}

export async function recordStatusChecks(checks) {
  await withTransaction(async (connection) => {
    for (const check of checks) {
      const previous = await selectOne(`
        SELECT is_up FROM status_checks
        WHERE service_id = ? ORDER BY checked_at DESC LIMIT 1
      `, [check.serviceId], connection);
      const insert = await execute(
        mysqlPool
          ? `INSERT IGNORE INTO status_checks (service_id, checked_at, is_up, latency_ms) VALUES (?, ?, ?, ?)`
          : `INSERT OR IGNORE INTO status_checks (service_id, checked_at, is_up, latency_ms) VALUES (?, ?, ?, ?)`,
        [check.serviceId, check.checkedAt, Number(check.up), check.latencyMs],
        connection,
      );
      const inserted = mysqlPool ? insert.affectedRows > 0 : insert.changes > 0;
      if (!inserted) continue;

      const incident = await selectOne(`
        SELECT id FROM status_incidents
        WHERE service_id = ? AND resolved_at IS NULL
        ORDER BY started_at DESC LIMIT 1
      `, [check.serviceId], connection);
      if (!check.up && !incident) {
        await execute(
          "INSERT INTO status_incidents (service_id, started_at) VALUES (?, ?)",
          [check.serviceId, check.checkedAt],
          connection,
        );
      } else if (check.up && incident) {
        await execute(
          "UPDATE status_incidents SET resolved_at = ? WHERE id = ?",
          [check.checkedAt, incident.id],
          connection,
        );
      } else if (previous && Boolean(previous.is_up) !== check.up && !check.up) {
        await execute(
          "INSERT INTO status_incidents (service_id, started_at) VALUES (?, ?)",
          [check.serviceId, check.checkedAt],
          connection,
        );
      }
    }
    await execute(
      "DELETE FROM status_checks WHERE checked_at < ?",
      [Date.now() - 90 * 24 * 60 * 60 * 1000],
      connection,
    );
  });
}

export async function getStatusSnapshot({
  now = Date.now(),
  periodMs = 30 * 24 * 60 * 60 * 1000,
  staleMs = 3 * 60 * 1000,
} = {}) {
  const services = await Promise.all(statusServices.map(async (service) => {
    const checks = await selectMany(`
      SELECT checked_at AS checkedAt, is_up AS isUp, latency_ms AS latencyMs
      FROM status_checks
      WHERE service_id = ? AND checked_at >= ?
      ORDER BY checked_at DESC
    `, [service.id, now - periodMs]);
    const latest = checks[0] ?? null;
    const upCount = checks.reduce((count, check) => count + Number(Boolean(check.isUp)), 0);
    const missingRecentSamples = latest
      ? Math.min(30, Math.max(0, Math.floor((now - Number(latest.checkedAt)) / statusMonitorIntervalMs)))
      : 30;
    const availableHistorySlots = 30 - missingRecentSamples;
    const recentChecks = checks.slice(0, availableHistorySlots).reverse();
    const history = Array(30).fill(null);
    const historyStart = availableHistorySlots - recentChecks.length;
    recentChecks.forEach((check, index) => {
      history[historyStart + index] = Boolean(check.isUp);
    });

    return {
      ...service,
      status: !latest || now - Number(latest.checkedAt) > staleMs
        ? "unknown"
        : Boolean(latest.isUp)
          ? "operational"
          : "outage",
      availability: checks.length ? (upCount / checks.length) * 100 : null,
      sampleCount: checks.length,
      checkedAt: latest ? Number(latest.checkedAt) : null,
      latencyMs: latest ? Number(latest.latencyMs) : null,
      history,
    };
  }));
  const incidents = await selectMany(`
    SELECT id, service_id AS serviceId, started_at AS startedAt, resolved_at AS resolvedAt
    FROM status_incidents
    ORDER BY started_at DESC
    LIMIT 10
  `);

  return {
    checkedAt: now,
    status: services.every((service) => service.status === "operational")
      ? "operational"
      : services.some((service) => service.status === "outage")
        ? "outage"
        : "unknown",
    services,
    incidents: incidents.map((incident) => ({
      ...incident,
      id: Number(incident.id),
      startedAt: Number(incident.startedAt),
      resolvedAt: incident.resolvedAt === null ? null : Number(incident.resolvedAt),
    })),
  };
}

export async function storeWarning({ guildId, userId, moderatorId, reason }, { now = Date.now() } = {}) {
  return withTransaction(async (connection) => {
    if (mysqlPool) {
      await execute(`
        INSERT INTO warning_automation_locks (guild_id, user_id)
        VALUES (?, ?)
        ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)
      `, [guildId, userId], connection);
    } else {
      await execute(
        "INSERT OR IGNORE INTO warning_automation_locks (guild_id, user_id) VALUES (?, ?)",
        [guildId, userId],
        connection,
      );
    }

    await execute(
      "INSERT INTO warnings (guild_id, user_id, moderator_id, reason) VALUES (?, ?, ?, ?)",
      [guildId, userId, moderatorId, reason],
      connection,
    );

    const settingsRow = await selectOne(
      "SELECT moderation_settings_json FROM guild_settings WHERE guild_id = ?",
      [guildId],
      connection,
    );
    const settings = parseModerationSettings(settingsRow?.moderation_settings_json);
    const cutoff = new Date(now - settings.warning_window_days * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 19)
      .replace("T", " ");
    const countRow = await selectOne(`
      SELECT COUNT(*) AS warningCount
      FROM warnings
      WHERE guild_id = ? AND user_id = ? AND created_at >= ?
    `, [guildId, userId, cutoff], connection);
    const warningCount = Number(countRow.warningCount);
    const escalation = settings.warning_action !== "none" &&
      warningCount === settings.minimum_warnings
      ? {
          action: settings.warning_action,
          mute_duration_minutes: settings.mute_duration_minutes,
          temporary_ban_hours: settings.temporary_ban_hours,
        }
      : null;

    return { warningCount, escalation };
  });
}

export async function getWarnings(guildId, userId) {
  const warnings = await selectMany(`
    SELECT moderator_id AS moderatorId, reason, created_at AS createdAt
    FROM warnings
    WHERE guild_id = ? AND user_id = ?
    ORDER BY id DESC
    LIMIT 5
  `, [guildId, userId]);
  return warnings;
}

export async function getWarningCount(guildId, userId, windowDays = 30) {
  const cutoff = new Date(Date.now() - Math.max(1, Number(windowDays) || 30) * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
  const row = await selectOne(`
    SELECT COUNT(*) AS warningCount
    FROM warnings
    WHERE guild_id = ? AND user_id = ? AND created_at >= ?
  `, [guildId, userId, cutoff]);
  return Number(row?.warningCount || 0);
}

export async function scheduleTemporaryBan(guildId, userId, expiresAt) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO temporary_bans (guild_id, user_id, expires_at)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE expires_at = VALUES(expires_at)
    `, [guildId, userId, expiresAt]);
    return;
  }

  await execute(`
    INSERT INTO temporary_bans (guild_id, user_id, expires_at)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET expires_at = excluded.expires_at
  `, [guildId, userId, expiresAt]);
}

export async function getDueTemporaryBans(now = Date.now()) {
  return selectMany(`
    SELECT guild_id AS guildId, user_id AS userId, expires_at AS expiresAt
    FROM temporary_bans
    WHERE expires_at <= ?
    ORDER BY expires_at
  `, [now]);
}

export async function removeTemporaryBan(guildId, userId) {
  await execute(
    "DELETE FROM temporary_bans WHERE guild_id = ? AND user_id = ?",
    [guildId, userId],
  );
}

export async function getUserPreferences(userId) {
  const row = await selectOne("SELECT * FROM user_preferences WHERE user_id = ?", [userId]);

  if (!row) {
    return {
      language: "de",
      theme: "dark",
      background_color: "#101116",
      surface_color: "#191a22",
      accent_color: "#a68aff",
    };
  }

  return {
    language: row.language,
    theme: row.theme,
    background_color: row.background_color,
    surface_color: row.surface_color,
    accent_color: row.accent_color,
  };
}

export async function saveUserPreferences(userId, preferences) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO user_preferences (
        user_id, language, theme, background_color, surface_color, accent_color
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        language = VALUES(language),
        theme = VALUES(theme),
        background_color = VALUES(background_color),
        surface_color = VALUES(surface_color),
        accent_color = VALUES(accent_color)
    `, [
      userId,
      preferences.language,
      preferences.theme,
      preferences.background_color,
      preferences.surface_color,
      preferences.accent_color,
    ]);
    return;
  }
  await execute(`
    INSERT INTO user_preferences (
      user_id, language, theme, background_color, surface_color, accent_color, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id) DO UPDATE SET
      language = excluded.language,
      theme = excluded.theme,
      background_color = excluded.background_color,
      surface_color = excluded.surface_color,
      accent_color = excluded.accent_color,
      updated_at = CURRENT_TIMESTAMP
  `, [
    userId,
    preferences.language,
    preferences.theme,
    preferences.background_color,
    preferences.surface_color,
    preferences.accent_color,
  ]);
}

export async function getUserConnections(userId) {
  return selectMany(`
    SELECT provider, external_id, display_name, avatar_url, connected_at
    FROM user_connections
    WHERE user_id = ?
    ORDER BY provider
  `, [userId]);
}

export async function saveUserConnection(userId, provider, connection) {
  if (mysqlPool) {
    await execute(`
      INSERT INTO user_connections (user_id, provider, external_id, display_name, avatar_url)
      VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        external_id = VALUES(external_id),
        display_name = VALUES(display_name),
        avatar_url = VALUES(avatar_url),
        connected_at = CURRENT_TIMESTAMP
    `, [userId, provider, connection.externalId, connection.displayName, connection.avatarUrl]);
    return;
  }
  await execute(`
    INSERT INTO user_connections (user_id, provider, external_id, display_name, avatar_url)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, provider) DO UPDATE SET
      external_id = excluded.external_id,
      display_name = excluded.display_name,
      avatar_url = excluded.avatar_url,
      connected_at = CURRENT_TIMESTAMP
  `, [userId, provider, connection.externalId, connection.displayName, connection.avatarUrl]);
}

export async function deleteUserConnection(userId, provider) {
  await execute("DELETE FROM user_connections WHERE user_id = ? AND provider = ?", [userId, provider]);
}

export async function getSocialLinks(userId) {
  return selectMany(
    "SELECT id, label, url FROM user_social_links WHERE user_id = ? ORDER BY id",
    [userId],
  );
}

export async function replaceSocialLinks(userId, links) {
  await withTransaction(async (connection) => {
    await execute("DELETE FROM user_social_links WHERE user_id = ?", [userId], connection);
    for (const link of links) {
      await execute(
        "INSERT INTO user_social_links (user_id, label, url) VALUES (?, ?, ?)",
        [userId, link.label, link.url],
        connection,
      );
    }
  });
}

export async function createUserNotification(userId, title, message) {
  await execute(
    "INSERT INTO user_notifications (user_id, title, message) VALUES (?, ?, ?)",
    [userId, title, message],
  );
}

export async function getUserNotifications(userId) {
  return selectMany(`
    SELECT id, title, message, created_at AS createdAt, read_at AS readAt
    FROM user_notifications
    WHERE user_id = ?
    ORDER BY id DESC
    LIMIT 50
  `, [userId]);
}

export async function getUnreadNotificationCount(userId) {
  const row = await selectOne(
    "SELECT COUNT(*) AS count FROM user_notifications WHERE user_id = ? AND read_at IS NULL",
    [userId],
  );
  return Number(row.count);
}

export async function markUserNotificationsRead(userId) {
  await execute(`
    UPDATE user_notifications
    SET read_at = CURRENT_TIMESTAMP
    WHERE user_id = ? AND read_at IS NULL
  `, [userId]);
}
