#!/usr/bin/env node
// MCP-Server: generalisierte Steuerung von Google Docs + Drive.
// Tools: Dateien anlegen/suchen/kopieren/teilen/exportieren, Kommentare
// erstellen/beantworten/aufloesen/loeschen, Docs-Text einfuegen/anhaengen/
// ersetzen sowie ein Passthrough (docs_batch_update) fuer beliebige
// Docs-API-Requests. Auth laeuft ueber OAuth2 (siehe auth.js / README).
//
// stdio-Transport: NIE nach stdout schreiben (nur Protokoll); Logs -> stderr.
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const {
  StdioServerTransport,
} = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");
const { getDocs, getDrive } = require("./google-client");

const server = new McpServer({ name: "google", version: "1.0.0" });

// ---------- Hilfsfunktionen ----------
function ok(data) {
  const text =
    typeof data === "string" ? data : JSON.stringify(data, null, 2);
  return { content: [{ type: "text", text }] };
}

function fail(err) {
  const msg =
    (err && err.response && err.response.data
      ? JSON.stringify(err.response.data)
      : err && err.message) || String(err);
  return { content: [{ type: "text", text: "ERROR: " + msg }], isError: true };
}

// Registriert ein Tool mit einheitlichem Fehler-Handling.
function tool(name, description, inputSchema, handler) {
  server.registerTool(name, { description, inputSchema }, async (args) => {
    try {
      return await handler(args || {});
    } catch (e) {
      process.stderr.write(`[${name}] ${e && e.stack ? e.stack : e}\n`);
      return fail(e);
    }
  });
}

// Extrahiert reinen Text aus einem Docs-Document.
function docToPlainText(doc) {
  const out = [];
  const content = (doc.body && doc.body.content) || [];
  for (const el of content) {
    if (!el.paragraph) continue;
    for (const pe of el.paragraph.elements || []) {
      if (pe.textRun && pe.textRun.content) out.push(pe.textRun.content);
    }
  }
  return out.join("");
}

// ============================================================
//  DRIVE: Dateien
// ============================================================
tool(
  "drive_list",
  "Listet/sucht Dateien in Google Drive. 'q' ist eine Drive-Query " +
    "(z.B. \"name contains 'Report'\", \"mimeType='application/vnd.google-apps.document'\", " +
    "\"'<folderId>' in parents\", \"trashed=false\").",
  {
    q: z.string().optional().describe("Drive-Suchquery (optional)"),
    pageSize: z.number().int().min(1).max(100).optional().describe("max. Treffer (Default 25)"),
    orderBy: z.string().optional().describe("Sortierung, z.B. 'modifiedTime desc'"),
  },
  async ({ q, pageSize, orderBy }) => {
    const drive = getDrive();
    const res = await drive.files.list({
      q,
      pageSize: pageSize || 25,
      orderBy,
      spaces: "drive",
      fields:
        "nextPageToken, files(id,name,mimeType,modifiedTime,owners(displayName,emailAddress),webViewLink,parents)",
    });
    return ok(res.data);
  }
);

tool(
  "drive_get",
  "Liefert die Metadaten einer Drive-Datei.",
  {
    fileId: z.string().describe("ID der Datei"),
    fields: z.string().optional().describe("Feldmaske (Default: gaengige Felder)"),
  },
  async ({ fileId, fields }) => {
    const drive = getDrive();
    const res = await drive.files.get({
      fileId,
      fields:
        fields ||
        "id,name,mimeType,modifiedTime,createdTime,owners(displayName,emailAddress),webViewLink,parents,size,trashed",
    });
    return ok(res.data);
  }
);

tool(
  "drive_create_document",
  "Erstellt ein neues Google-Doc. Optional mit Anfangstext und Zielordner.",
  {
    title: z.string().describe("Titel des Dokuments"),
    text: z.string().optional().describe("Optionaler Anfangstext"),
    folderId: z.string().optional().describe("ID des Zielordners (optional)"),
  },
  async ({ title, text, folderId }) => {
    const drive = getDrive();
    const created = await drive.files.create({
      requestBody: {
        name: title,
        mimeType: "application/vnd.google-apps.document",
        parents: folderId ? [folderId] : undefined,
      },
      fields: "id,name,webViewLink",
    });
    const documentId = created.data.id;
    if (text) {
      const docs = getDocs();
      try {
        await docs.documents.batchUpdate({
          documentId,
          requestBody: {
            requests: [{ insertText: { location: { index: 1 }, text } }],
          },
        });
      } catch (e) {
        // Verwaiste leere Datei vermeiden: bei fehlgeschlagenem Einfuegen
        // das gerade angelegte Dokument in den Papierkorb verschieben.
        try {
          await drive.files.update({
            fileId: documentId,
            requestBody: { trashed: true },
          });
        } catch (_) {
          /* Cleanup best-effort */
        }
        throw new Error(
          "Dokument angelegt, aber Anfangstext konnte nicht eingefuegt werden " +
            "(Dokument wurde in den Papierkorb verschoben): " +
            (e && e.message ? e.message : e)
        );
      }
    }
    return ok({ documentId, ...created.data });
  }
);

tool(
  "drive_create_folder",
  "Erstellt einen neuen Ordner in Drive.",
  {
    name: z.string().describe("Ordnername"),
    parentId: z.string().optional().describe("ID des uebergeordneten Ordners (optional)"),
  },
  async ({ name, parentId }) => {
    const drive = getDrive();
    const res = await drive.files.create({
      requestBody: {
        name,
        mimeType: "application/vnd.google-apps.folder",
        parents: parentId ? [parentId] : undefined,
      },
      fields: "id,name,webViewLink",
    });
    return ok(res.data);
  }
);

tool(
  "drive_copy",
  "Kopiert eine Drive-Datei.",
  {
    fileId: z.string().describe("ID der Quelldatei"),
    name: z.string().optional().describe("Name der Kopie (optional)"),
    parentId: z.string().optional().describe("Zielordner-ID (optional)"),
  },
  async ({ fileId, name, parentId }) => {
    const drive = getDrive();
    const res = await drive.files.copy({
      fileId,
      requestBody: {
        name,
        parents: parentId ? [parentId] : undefined,
      },
      fields: "id,name,webViewLink",
    });
    return ok(res.data);
  }
);

tool(
  "drive_trash",
  "Verschiebt eine Datei in den Papierkorb (trashed=true) oder stellt sie wieder her.",
  {
    fileId: z.string().describe("ID der Datei"),
    restore: z.boolean().optional().describe("true = wiederherstellen statt loeschen"),
  },
  async ({ fileId, restore }) => {
    const drive = getDrive();
    const res = await drive.files.update({
      fileId,
      requestBody: { trashed: !restore },
      fields: "id,name,trashed",
    });
    return ok(res.data);
  }
);

tool(
  "drive_share",
  "Teilt eine Datei mit einer Person (legt eine Permission an).",
  {
    fileId: z.string().describe("ID der Datei"),
    emailAddress: z.string().describe("E-Mail der Person"),
    role: z
      .enum(["reader", "commenter", "writer", "owner"])
      .describe("Rolle: reader, commenter, writer oder owner"),
    sendNotificationEmail: z
      .boolean()
      .optional()
      .describe("Benachrichtigungsmail senden (Default true)"),
  },
  async ({ fileId, emailAddress, role, sendNotificationEmail }) => {
    const drive = getDrive();
    const res = await drive.permissions.create({
      fileId,
      sendNotificationEmail:
        sendNotificationEmail === undefined ? true : sendNotificationEmail,
      transferOwnership: role === "owner" ? true : undefined,
      requestBody: { type: "user", role, emailAddress },
      fields: "id,role,type,emailAddress",
    });
    return ok(res.data);
  }
);

tool(
  "drive_export",
  "Exportiert ein Google-Doc in ein anderes Format. Textformate werden als " +
    "Text geliefert, binaere Formate (z.B. PDF) als base64.",
  {
    fileId: z.string().describe("ID des Google-Docs"),
    mimeType: z
      .string()
      .describe(
        "Ziel-MIME-Typ, z.B. 'text/plain', 'text/markdown', 'application/pdf', " +
          "'application/vnd.openxmlformats-officedocument.wordprocessingml.document'"
      ),
  },
  async ({ fileId, mimeType }) => {
    const drive = getDrive();
    const res = await drive.files.export(
      { fileId, mimeType },
      { responseType: "arraybuffer" }
    );
    const buf = Buffer.from(res.data);
    const isText = /^text\//.test(mimeType) || mimeType.includes("json");
    if (isText) return ok(buf.toString("utf8"));
    return ok({ mimeType, encoding: "base64", data: buf.toString("base64") });
  }
);

// ============================================================
//  DRIVE: Kommentare
// ============================================================
const COMMENT_FIELDS =
  "comments(id,content,htmlContent,resolved,createdTime,modifiedTime," +
  "author(displayName,emailAddress),quotedFileContent(value)," +
  "replies(id,content,action,createdTime,author(displayName))),nextPageToken";

tool(
  "comments_list",
  "Listet Kommentare einer Drive-Datei (inkl. Antworten).",
  {
    fileId: z.string().describe("ID der Datei"),
    includeDeleted: z.boolean().optional().describe("geloeschte einbeziehen"),
    pageSize: z.number().int().min(1).max(100).optional(),
  },
  async ({ fileId, includeDeleted, pageSize }) => {
    const drive = getDrive();
    const res = await drive.comments.list({
      fileId,
      includeDeleted: !!includeDeleted,
      pageSize: pageSize || 100,
      fields: COMMENT_FIELDS,
    });
    return ok(res.data);
  }
);

tool(
  "comments_create",
  "Erstellt einen Kommentar an einer Drive-Datei. Optional mit zitiertem Text.",
  {
    fileId: z.string().describe("ID der Datei"),
    content: z.string().describe("Kommentartext"),
    quotedText: z
      .string()
      .optional()
      .describe("Optional: zitierter Textausschnitt, auf den sich der Kommentar bezieht"),
  },
  async ({ fileId, content, quotedText }) => {
    const drive = getDrive();
    const res = await drive.comments.create({
      fileId,
      fields: "id,content,resolved,author(displayName),quotedFileContent(value)",
      requestBody: {
        content,
        quotedFileContent: quotedText ? { value: quotedText } : undefined,
      },
    });
    return ok(res.data);
  }
);

tool(
  "comments_reply",
  "Antwortet auf einen Kommentar; optional Aufloesen (resolve) oder " +
    "Wiedereroeffnen (reopen). Mindestens 'content' oder 'action' angeben.",
  {
    fileId: z.string().describe("ID der Datei"),
    commentId: z.string().describe("ID des Kommentars"),
    content: z.string().optional().describe("Antworttext (optional, wenn 'action' gesetzt)"),
    action: z
      .enum(["resolve", "reopen"])
      .optional()
      .describe("optionale Aktion auf den Kommentar-Thread"),
  },
  async ({ fileId, commentId, content, action }) => {
    if (!content && !action) {
      throw new Error("Entweder 'content' oder 'action' ist erforderlich.");
    }
    const drive = getDrive();
    const res = await drive.replies.create({
      fileId,
      commentId,
      fields: "id,content,action,author(displayName)",
      requestBody: {
        ...(content ? { content } : {}),
        ...(action ? { action } : {}),
      },
    });
    return ok(res.data);
  }
);

tool(
  "comments_delete",
  "Loescht einen Kommentar.",
  {
    fileId: z.string().describe("ID der Datei"),
    commentId: z.string().describe("ID des Kommentars"),
  },
  async ({ fileId, commentId }) => {
    const drive = getDrive();
    await drive.comments.delete({ fileId, commentId });
    return ok({ deleted: true, commentId });
  }
);

// ============================================================
//  DOCS: Inhalt
// ============================================================
tool(
  "docs_get_text",
  "Liefert den reinen Text eines Google-Docs.",
  { documentId: z.string().describe("ID des Dokuments") },
  async ({ documentId }) => {
    const docs = getDocs();
    const res = await docs.documents.get({ documentId });
    return ok({ title: res.data.title, text: docToPlainText(res.data) });
  }
);

tool(
  "docs_get",
  "Liefert die vollstaendige Docs-Struktur (JSON) eines Dokuments.",
  { documentId: z.string().describe("ID des Dokuments") },
  async ({ documentId }) => {
    const docs = getDocs();
    const res = await docs.documents.get({ documentId });
    return ok(res.data);
  }
);

tool(
  "docs_insert_text",
  "Fuegt Text an einer Zeichenposition (index) ein. index 1 = Anfang des Textes.",
  {
    documentId: z.string().describe("ID des Dokuments"),
    text: z.string().describe("einzufuegender Text"),
    index: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("Einfuegeposition (Default 1 = Dokumentanfang)"),
  },
  async ({ documentId, text, index }) => {
    const docs = getDocs();
    const res = await docs.documents.batchUpdate({
      documentId,
      requestBody: {
        requests: [{ insertText: { location: { index: index || 1 }, text } }],
      },
    });
    return ok(res.data);
  }
);

tool(
  "docs_append_text",
  "Haengt Text ans Ende des Dokuments an.",
  {
    documentId: z.string().describe("ID des Dokuments"),
    text: z.string().describe("anzuhaengender Text"),
  },
  async ({ documentId, text }) => {
    const docs = getDocs();
    const res = await docs.documents.batchUpdate({
      documentId,
      requestBody: {
        requests: [
          { insertText: { endOfSegmentLocation: {}, text } },
        ],
      },
    });
    return ok(res.data);
  }
);

tool(
  "docs_replace_text",
  "Ersetzt alle Vorkommen eines Textes im Dokument.",
  {
    documentId: z.string().describe("ID des Dokuments"),
    find: z.string().describe("zu suchender Text"),
    replace: z.string().describe("Ersatztext"),
    matchCase: z.boolean().optional().describe("Gross/Klein beachten (Default false)"),
  },
  async ({ documentId, find, replace, matchCase }) => {
    const docs = getDocs();
    const res = await docs.documents.batchUpdate({
      documentId,
      requestBody: {
        requests: [
          {
            replaceAllText: {
              containsText: { text: find, matchCase: !!matchCase },
              replaceText: replace,
            },
          },
        ],
      },
    });
    return ok(res.data);
  }
);

tool(
  "docs_batch_update",
  "Passthrough: fuehrt beliebige Docs-API-Requests aus (documents.batchUpdate). " +
    "Erwartet ein Array 'requests' im Docs-API-Format (insertText, deleteContentRange, " +
    "updateTextStyle, insertTableRow, createParagraphBullets usw.). Maximale Flexibilitaet.",
  {
    documentId: z.string().describe("ID des Dokuments"),
    requests: z
      .array(z.record(z.any()))
      .describe("Array von Docs-API-Request-Objekten"),
  },
  async ({ documentId, requests }) => {
    const docs = getDocs();
    const res = await docs.documents.batchUpdate({
      documentId,
      requestBody: { requests },
    });
    return ok(res.data);
  }
);

// ============================================================
//  DRIVE: Passthrough fuer beliebige Datei-Metadaten-Updates
// ============================================================
tool(
  "drive_update_metadata",
  "Aktualisiert Metadaten einer Datei (z.B. Umbenennen, Stern, Beschreibung) " +
    "und/oder verschiebt sie (addParents/removeParents).",
  {
    fileId: z.string().describe("ID der Datei"),
    name: z.string().optional().describe("neuer Name"),
    description: z.string().optional().describe("neue Beschreibung"),
    starred: z.boolean().optional().describe("mit Stern markieren"),
    addParents: z.string().optional().describe("Ordner-ID(s) hinzufuegen (kommagetrennt)"),
    removeParents: z.string().optional().describe("Ordner-ID(s) entfernen (kommagetrennt)"),
  },
  async ({ fileId, name, description, starred, addParents, removeParents }) => {
    const drive = getDrive();
    const requestBody = {};
    if (name !== undefined) requestBody.name = name;
    if (description !== undefined) requestBody.description = description;
    if (starred !== undefined) requestBody.starred = starred;
    const res = await drive.files.update({
      fileId,
      addParents,
      removeParents,
      requestBody,
      fields: "id,name,description,starred,parents",
    });
    return ok(res.data);
  }
);

// ---------- Start ----------
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write("MCP google server bereit (Docs + Drive).\n");
}

main().catch((e) => {
  process.stderr.write(
    "MCP google server FATAL: " + ((e && e.stack) || e) + "\n"
  );
  process.exit(1);
});
