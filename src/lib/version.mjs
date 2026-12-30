// Versionskennung der aktuellen Auslieferung. Der Wert wird beim Build durch
// astro.config.mjs ersetzt und ändert sich mit jeder neuen Version (Deploy).
export const APP_VERSION = __WOLF_VERSION__;

// Lesbare Version für die Anzeige, z. B. "1.0.0.412". Wird ebenfalls beim Build ersetzt.
export const APP_RELEASE = __WOLF_RELEASE__;
