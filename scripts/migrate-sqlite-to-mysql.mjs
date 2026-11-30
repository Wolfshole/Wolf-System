import "dotenv/config";
import { join, resolve } from "node:path";

const requiredDatabaseVariables = ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD"];
const missingVariables = requiredDatabaseVariables.filter((name) => !process.env[name]);
if (missingVariables.length) {
  throw new Error(`Setze vor der Migration diese Datenbankvariablen: ${missingVariables.join(", ")}.`);
}

const sourcePath = resolve(
  process.env.WOLF_DATABASE_PATH || join(process.cwd(), ".data", "wolf.sqlite"),
);
const { closeDatabase, migrateSqliteToMysql } = await import("../src/lib/server/db.mjs");

try {
  const migrated = await migrateSqliteToMysql(sourcePath);
  for (const [table, rowCount] of Object.entries(migrated)) {
    console.info(`${table}: ${rowCount} Datensätze übertragen`);
  }
  console.info("SQLite-Migration abgeschlossen.");
} finally {
  await closeDatabase();
}
