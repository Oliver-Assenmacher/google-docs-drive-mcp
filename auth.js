#!/usr/bin/env node
// Einmaliger OAuth2-Consent fuer den Google-MCP-Server (Desktop-App-Flow).
// Startet einen lokalen Loopback-Server, oeffnet die Google-Zustimmungsseite,
// tauscht den Code gegen Tokens und speichert sie (inkl. refresh_token).
//
// Voraussetzung: credentials.json (Desktop-App) liegt unter dem in config.js
// definierten Pfad (Standard: %USERPROFILE%\.google-mcp\credentials.json).
//
// Aufruf:  node auth.js
const fs = require("fs");
const http = require("http");
const path = require("path");
const { exec } = require("child_process");
const { URL } = require("url");
const {
  CONFIG_DIR,
  CREDENTIALS_PATH,
  TOKEN_PATH,
  SCOPES,
  OAUTH_PORT,
} = require("./config");
const { buildOAuthClient, loadClientConfig } = require("./google-client");

function openBrowser(url) {
  const platform = process.platform;
  let cmd;
  if (platform === "win32") cmd = `start "" "${url}"`;
  else if (platform === "darwin") cmd = `open "${url}"`;
  else cmd = `xdg-open "${url}"`;
  exec(cmd, (err) => {
    if (err) {
      process.stdout.write(
        "\nBrowser konnte nicht automatisch geoeffnet werden. " +
          "Bitte diese URL manuell oeffnen:\n" +
          url +
          "\n"
      );
    }
  });
}

async function main() {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  const redirectUri = `http://127.0.0.1:${OAUTH_PORT}/oauth2callback`;

  // Hinweis bei "web"-Client-Credentials: Loopback muss als Redirect-URI
  // registriert sein. Desktop-App-Credentials akzeptieren Loopback automatisch.
  const clientCfg = loadClientConfig();
  const rawCfg = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf8"));
  if (rawCfg.web) {
    const uris = clientCfg.redirect_uris || [];
    if (!uris.includes(redirectUri)) {
      process.stdout.write(
        "\nHINWEIS: Dies sind 'web'-Client-Credentials. Trage in der Cloud " +
          "Console als autorisierte Redirect-URI exakt ein:\n  " +
          redirectUri +
          "\n(Empfohlen: stattdessen einen 'Desktop-App'-Client verwenden.)\n"
      );
    }
  }

  const oAuth2Client = buildOAuthClient(redirectUri);

  const authUrl = oAuth2Client.generateAuthUrl({
    access_type: "offline", // noetig fuer refresh_token
    prompt: "consent", // erzwingt refresh_token auch bei erneutem Login
    scope: SCOPES,
  });

  const code = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, redirectUri);
        if (u.pathname !== "/oauth2callback") {
          res.writeHead(404);
          res.end("not found");
          return;
        }
        const err = u.searchParams.get("error");
        const c = u.searchParams.get("code");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          "<html><body style='font-family:sans-serif'>" +
            (err
              ? "<h2>Fehler bei der Anmeldung: " + err + "</h2>"
              : "<h2>Anmeldung erfolgreich.</h2><p>Du kannst dieses Fenster schliessen.</p>") +
            "</body></html>"
        );
        server.close();
        if (err) reject(new Error("OAuth error: " + err));
        else resolve(c);
      } catch (e) {
        reject(e);
      }
    });
    server.on("error", reject);
    server.listen(OAUTH_PORT, "127.0.0.1", () => {
      process.stdout.write(
        `\nOeffne den Browser zur Google-Anmeldung (Port ${OAUTH_PORT})...\n`
      );
      openBrowser(authUrl);
    });
  });

  const { tokens } = await oAuth2Client.getToken(code);
  if (!tokens.refresh_token) {
    process.stdout.write(
      "\nWARNUNG: Kein refresh_token erhalten. Entferne ggf. den App-Zugriff " +
        "unter https://myaccount.google.com/permissions und wiederhole 'node auth.js'.\n"
    );
  }
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
  process.stdout.write(`\nToken gespeichert: ${TOKEN_PATH}\n`);
  process.stdout.write("Fertig. Der MCP-Server kann jetzt genutzt werden.\n");
}

main().catch((e) => {
  process.stderr.write("\nAuth fehlgeschlagen: " + (e && e.message) + "\n");
  process.exit(1);
});
