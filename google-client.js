// Baut einen autorisierten Google-OAuth2-Client und liefert Docs/Drive-Clients.
// Laedt verzoegert (lazy): der MCP-Server startet auch ohne Token, damit
// tools/list funktioniert; die Auth wird erst beim ersten Tool-Aufruf geprueft.
const fs = require("fs");
const { google } = require("googleapis");
const { CREDENTIALS_PATH, TOKEN_PATH } = require("./config");

let _auth = null;

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

// Liest die Client-Daten aus der Cloud-Console-Datei (installed ODER web).
function loadClientConfig() {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error(
      `OAuth-Credentials fehlen: ${CREDENTIALS_PATH}. ` +
        `Lade die Desktop-App-credentials.json aus der Google Cloud Console ` +
        `dorthin (siehe README).`
    );
  }
  const raw = readJson(CREDENTIALS_PATH);
  const c = raw.installed || raw.web;
  if (!c || !c.client_id || !c.client_secret) {
    throw new Error(
      `Ungueltige credentials.json (${CREDENTIALS_PATH}): erwarte ` +
        `{ "installed": { client_id, client_secret, redirect_uris } }.`
    );
  }
  return c;
}

function buildOAuthClient(redirectUri) {
  const c = loadClientConfig();
  const redirect =
    redirectUri ||
    (c.redirect_uris && c.redirect_uris[0]) ||
    "http://127.0.0.1:53682/oauth2callback";
  return new google.auth.OAuth2(c.client_id, c.client_secret, redirect);
}

// Liefert einen einsatzbereiten, authentifizierten Client (mit Token).
// Aktualisierte Tokens werden automatisch zurueckgeschrieben.
function getAuth() {
  if (_auth) return _auth;
  const oAuth2Client = buildOAuthClient();
  if (!fs.existsSync(TOKEN_PATH)) {
    throw new Error(
      `Kein Google-Token: ${TOKEN_PATH}. Fuehre einmalig 'node auth.js' ` +
        `aus, um dich anzumelden (siehe README).`
    );
  }
  const token = readJson(TOKEN_PATH);
  oAuth2Client.setCredentials(token);
  let stored = token;
  oAuth2Client.on("tokens", (t) => {
    try {
      stored = { ...stored, ...t };
      fs.writeFileSync(TOKEN_PATH, JSON.stringify(stored, null, 2));
    } catch (e) {
      process.stderr.write("Token-Persist Fehler: " + e.message + "\n");
    }
  });
  _auth = oAuth2Client;
  return _auth;
}

function getDocs() {
  return google.docs({ version: "v1", auth: getAuth() });
}

function getDrive() {
  return google.drive({ version: "v3", auth: getAuth() });
}

module.exports = { buildOAuthClient, loadClientConfig, getAuth, getDocs, getDrive };
