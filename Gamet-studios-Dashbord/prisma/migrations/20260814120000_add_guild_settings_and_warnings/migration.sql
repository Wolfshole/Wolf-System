-- Server-wide dashboard and bot configuration.
CREATE TABLE "GuildSettings" (
    "guildId" TEXT NOT NULL,
    "prefix" TEXT NOT NULL DEFAULT '!',
    "welcomeChannel" TEXT,
    "welcomeMessage" TEXT,
    "moderation" BOOLEAN NOT NULL DEFAULT true,
    "fun" BOOLEAN NOT NULL DEFAULT true,
    "welcome" BOOLEAN NOT NULL DEFAULT false,
    "antispam" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuildSettings_pkey" PRIMARY KEY ("guildId")
);

-- Audit trail for warnings issued by the bot.
CREATE TABLE "Warning" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "moderatorId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Warning_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Warning_guildId_userId_createdAt_idx"
ON "Warning"("guildId", "userId", "createdAt");

CREATE INDEX "Warning_moderatorId_createdAt_idx"
ON "Warning"("moderatorId", "createdAt");

ALTER TABLE "Warning"
ADD CONSTRAINT "Warning_guildId_fkey"
FOREIGN KEY ("guildId") REFERENCES "GuildSettings"("guildId")
ON DELETE CASCADE ON UPDATE CASCADE;
