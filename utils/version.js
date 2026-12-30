const { execSync } = require("node:child_process");
const path = require("node:path");
const packageJson = require("../package.json");

const PROJECT_ROOT = path.join(__dirname, "..");

/** "1.0.0" + Build-Nummer 412 -> "1.0.0.412"; ohne Build-Nummer bleibt es bei "1.0.0". */
function formatRelease(version, buildCount) {
  return Number.isInteger(buildCount) && buildCount > 0 ? `${version}.${buildCount}` : version;
}

/**
 * Build-Nummer = Anzahl der Commits im Git-Verlauf. Sie steigt mit jedem Commit von selbst.
 * Ein flacher Klon (z. B. bei manchen Deploys) kennt den Verlauf nicht; dann gibt es keine Nummer,
 * statt eine falsche anzuzeigen. Mit der Variable WOLF_BUILD_NUMBER lässt sie sich fest vorgeben.
 */
function readBuildCount(root = PROJECT_ROOT, env = process.env) {
  if (/^\d{1,9}$/.test(env.WOLF_BUILD_NUMBER || "")) return Number(env.WOLF_BUILD_NUMBER);
  const git = (command) => execSync(`git ${command}`, { cwd: root, stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).toString().trim();
  try {
    if (git("rev-parse --is-shallow-repository") === "true") return null;
    const count = git("rev-list --count HEAD");
    return /^\d{1,9}$/.test(count) ? Number(count) : null;
  } catch {
    return null;
  }
}

/** Vollständige Version dieses Projektstands, z. B. "1.0.0.412". */
function resolveRelease(root, env) {
  return formatRelease(packageJson.version, readBuildCount(root, env));
}

module.exports = { formatRelease, readBuildCount, resolveRelease };
