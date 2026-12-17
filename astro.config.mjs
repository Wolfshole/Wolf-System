import { defineConfig } from "astro/config";
import netlify from "@astrojs/netlify";
import { execSync } from "node:child_process";

// Versionskennung des aktuellen Builds. Ändert sich bei jeder neuen Version,
// damit das Dashboard ein Versions-Banner anzeigen kann.
function resolveAppVersion() {
  const fromEnv = process.env.COMMIT_REF || process.env.DEPLOY_ID || process.env.BUILD_ID;
  if (fromEnv) return String(fromEnv);
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return String(Date.now());
  }
}

export default defineConfig({
  output: "server",
  adapter: netlify(),
  vite: {
    define: {
      __WOLF_VERSION__: JSON.stringify(resolveAppVersion()),
    },
  },
});
