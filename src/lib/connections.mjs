export const connectionProviders = {
  youtube: {
    name: "YouTube",
    clientId: "GOOGLE_CLIENT_ID",
    clientSecret: "GOOGLE_CLIENT_SECRET",
    redirectUri: "GOOGLE_REDIRECT_URI",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  },
  twitch: {
    name: "Twitch",
    clientId: "TWITCH_CLIENT_ID",
    clientSecret: "TWITCH_CLIENT_SECRET",
    redirectUri: "TWITCH_REDIRECT_URI",
    authorizeUrl: "https://id.twitch.tv/oauth2/authorize",
  },
};

export function providerIsConfigured(provider) {
  const config = connectionProviders[provider];
  return Boolean(
    config &&
      process.env[config.clientId] &&
      process.env[config.clientSecret] &&
      process.env[config.redirectUri],
  );
}

export function providerCallbackPath(provider) {
  return `/api/connections/${provider}/callback`;
}
