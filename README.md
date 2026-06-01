# Google Docs + Drive MCP Server

A generalized [Model Context Protocol](https://modelcontextprotocol.io) (MCP)
server that lets AI assistants (GitHub Copilot CLI, Claude Desktop, …) control
**Google Docs** and **Google Drive**: create, read, edit, comment, share and
export documents — plus a passthrough tool for arbitrary Google Docs API
requests.

## Features

**19 tools** across Drive files, Drive comments and Docs content:

**Drive — files**
- `drive_list` — search/list files with a Drive query
- `drive_get` — file metadata
- `drive_create_document` — create a new Google Doc (optional initial text + target folder)
- `drive_create_folder` — create a folder
- `drive_copy` — copy a file
- `drive_trash` — move to trash / restore
- `drive_share` — share with a user (reader/commenter/writer/owner)
- `drive_export` — export a Doc (text → text, binary → base64)
- `drive_update_metadata` — rename / star / describe / move

**Drive — comments**
- `comments_list` — list comments (incl. replies)
- `comments_create` — add a comment (optional quoted text)
- `comments_reply` — reply, optionally `resolve` / `reopen`
- `comments_delete` — delete a comment

**Docs — content**
- `docs_get_text` — plain text
- `docs_get` — full Docs JSON structure
- `docs_insert_text` — insert text at an index
- `docs_append_text` — append to the end
- `docs_replace_text` — replace all occurrences
- `docs_batch_update` — **passthrough** for any Docs API requests

## How it works

| File | Purpose |
|------|---------|
| `index.js` | MCP server (stdio); registers all tools |
| `google-client.js` | Lazy OAuth2 client + Docs/Drive clients (auto token refresh) |
| `auth.js` | One-time OAuth2 consent (loopback flow → `token.json`) |
| `config.js` | Paths & scopes (overridable via env vars) |
| `mcp.config.example.json` | Example MCP client configuration |

OAuth credentials and the token are stored **outside the project** under
`~/.google-mcp/` (`credentials.json`, `token.json`) and are never committed.
The server uses **lazy auth**: it boots and lists its tools without credentials;
authentication is only required on the first tool call.

## Setup

### 1. Create a Google Cloud project + OAuth client

1. **Project:** https://console.cloud.google.com/ → create/select a project.
2. **Enable APIs:** *APIs & Services → Library* → enable **Google Docs API** and
   **Google Drive API**.
3. **OAuth consent screen:** *APIs & Services → OAuth consent screen* → choose
   **External** (or **Internal** for a Google Workspace org) → fill in app name and
   emails. If the app stays in *Testing*, add your Google address as a **test user**.
4. **OAuth client ID:** *APIs & Services → Credentials → Create credentials →
   OAuth client ID* → application type **Desktop app** → **download the JSON**.
5. Save the downloaded file as:
   ```
   ~/.google-mcp/credentials.json
   ```
   On Windows: `%USERPROFILE%\.google-mcp\credentials.json`.

### 2. Install

```bash
npm install
```

### 3. Authenticate (one-time)

```bash
npm run auth        # or: node auth.js
```
A browser opens → pick your Google account → allow access. A `token.json`
(with a refresh token) is written to `~/.google-mcp/`; the server then refreshes
access tokens automatically.

### 4. Try it without a client (MCP Inspector)

```bash
npx @modelcontextprotocol/inspector node index.js
```

### 5. Wire it into your MCP client

Copy `mcp.config.example.json`, set the absolute path to `index.js`, and point your
client at it. For the GitHub Copilot CLI:

```bash
copilot --mcp-config /absolute/path/to/mcp.config.example.json
```

## Configuration (environment variables)

| Variable | Default | Purpose |
|----------|---------|---------|
| `GOOGLE_MCP_DIR` | `~/.google-mcp` | Base dir for credentials/token |
| `GOOGLE_OAUTH_CREDENTIALS` | `<DIR>/credentials.json` | OAuth client file |
| `GOOGLE_OAUTH_TOKEN` | `<DIR>/token.json` | Stored token |
| `GOOGLE_OAUTH_PORT` | `53682` | Loopback port for the consent flow |

## Security notes

- The default OAuth scopes are `documents` + full `drive` — i.e. access to **all**
  Drive files of the authenticated account. To restrict access to only files the
  app creates or that are explicitly opened, change the scope in `config.js` to
  `https://www.googleapis.com/auth/drive.file`, delete `token.json`, and re-run
  `node auth.js`.
- Never commit `credentials.json` or `token.json` (they are gitignored).
- No `refresh_token`? Remove the app at
  https://myaccount.google.com/permissions and re-run `node auth.js`.

## License

MIT — see [LICENSE](./LICENSE).
