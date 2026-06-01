// Gemeinsame Konfiguration fuer den Google-MCP-Server.
// Credentials und Token liegen BEWUSST ausserhalb des Repos, damit keine
// Secrets eingecheckt werden. Pfade sind per Env ueberschreibbar.
const os = require("os");
const path = require("path");

const HOME = os.homedir();
const CONFIG_DIR =
  process.env.GOOGLE_MCP_DIR || path.join(HOME, ".google-mcp");

// OAuth-Client-Datei aus der Google Cloud Console (Desktop-App):
// { "installed": { "client_id", "client_secret", "redirect_uris": [...] } }
const CREDENTIALS_PATH =
  process.env.GOOGLE_OAUTH_CREDENTIALS ||
  path.join(CONFIG_DIR, "credentials.json");

// Vom auth.js erzeugtes Token (enthaelt refresh_token):
const TOKEN_PATH =
  process.env.GOOGLE_OAUTH_TOKEN || path.join(CONFIG_DIR, "token.json");

// Scopes: documents (Docs lesen/schreiben) + drive (Dateien + Kommentare).
// Voller drive-Scope, damit auch bestehende, nicht von der App erstellte
// Dateien gesteuert werden koennen. Bei Bedarf auf drive.file einschraenken.
const SCOPES = [
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/drive",
];

// Loopback-Port fuer den einmaligen OAuth-Consent (Desktop-App-Flow).
const OAUTH_PORT = Number(process.env.GOOGLE_OAUTH_PORT || 53682);

module.exports = {
  CONFIG_DIR,
  CREDENTIALS_PATH,
  TOKEN_PATH,
  SCOPES,
  OAUTH_PORT,
};
