import { DurableObject } from "cloudflare:workers";
import { frameToBytes } from "@rito-blue/cli/core/util";
import type { FormattedLabel, UnsignedLabel, CreateReportData, SavedReport } from "@rito-blue/cli/core/types";
import { formatLabel, toSignedLabel } from "@rito-blue/cli/core/labels";
import { parsePrivateKey } from "@rito-blue/cli/core/crypto";

interface Env {
    SUBSCRIBERS: DurableObjectNamespace<LabelerSubscribers>;
    LABELER_DID: string;
    LABELER_SIGNING_KEY: string;
}

export class LabelerSubscribers extends DurableObject<Env> {
    private sessions = new Set<WebSocket>();
    private sql: any; // Using any to avoid DTS issues with varying worker-types versions

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        // @ts-ignore
        this.sql = ctx.storage.sql;
        this.initializeSchema();
    }

    private initializeSchema() {
        this.sql.exec(`
            CREATE TABLE IF NOT EXISTS labels (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                src TEXT NOT NULL,
                uri TEXT NOT NULL,
                cid TEXT,
                val TEXT NOT NULL,
                neg INTEGER NOT NULL,
                cts TEXT NOT NULL,
                exp TEXT,
                sig BLOB NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_labels_uri ON labels(uri);
            
            CREATE TABLE IF NOT EXISTS reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                reason_type TEXT NOT NULL,
                reason TEXT,
                subject_type TEXT NOT NULL,
                subject_uri TEXT NOT NULL,
                subject_cid TEXT,
                reported_by TEXT NOT NULL,
                created_at TEXT NOT NULL,
                status TEXT NOT NULL,
                notes TEXT
            );
            
            CREATE TABLE IF NOT EXISTS moderators (
                did TEXT PRIMARY KEY,
                added_at TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'tools.ozone.team.defs#roleModerator',
                disabled INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS moderation_subjects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uri TEXT UNIQUE,
                type TEXT NOT NULL,
                cid TEXT,
                review_state TEXT NOT NULL DEFAULT 'tools.ozone.moderation.defs#reviewOpen',
                last_reported_at TEXT,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS moderation_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                subject_uri TEXT NOT NULL,
                type TEXT NOT NULL, -- e.g., 'tools.ozone.moderation.defs#modEventReport'
                payload TEXT,       -- JSON payload of the event
                created_by TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_mod_events_subject ON moderation_events(subject_uri);
        `);
        // Migration for existing tables
        try { this.sql.exec("ALTER TABLE moderators ADD COLUMN role TEXT NOT NULL DEFAULT 'tools.ozone.team.defs#roleModerator'"); } catch {}
        try { this.sql.exec("ALTER TABLE moderators ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0"); } catch {}
        try { this.sql.exec("ALTER TABLE moderation_subjects ADD COLUMN id INTEGER"); } catch {}
    }

    async fetch(request: Request): Promise<Response> {
        const upgradeHeader = request.headers.get("Upgrade");
        if (!upgradeHeader || upgradeHeader !== "websocket") {
            return new Response("Expected Upgrade: websocket", { status: 426 });
        }

        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);

        await this.handleSession(server);

        return new Response(null, {
            status: 101,
            webSocket: client,
        });
    }

    private async handleSession(ws: WebSocket) {
        // @ts-ignore
        ws.accept();
        this.sessions.add(ws);

        ws.addEventListener("close", () => {
            this.sessions.delete(ws);
        });

        ws.addEventListener("error", () => {
            this.sessions.delete(ws);
        });
    }

    async broadcastLabel(seq: number, label: FormattedLabel) {
        const bytes = frameToBytes("message", { seq, labels: [label] }, "#labels");
        for (const ws of this.sessions) {
            try {
                ws.send(bytes);
            } catch (e) {
                this.sessions.delete(ws);
            }
        }
    }

    // --- DB RPC Methods ---

    async saveLabel(label: UnsignedLabel, actorDid?: string): Promise<{ id: number }> {
        const signingKey = parsePrivateKey(this.env.LABELER_SIGNING_KEY);
        const signed = toSignedLabel(label, signingKey);
        const { src, uri, cid, val, neg, cts, exp, sig } = signed;

        const result = this.sql.exec(
            `INSERT INTO labels (src, uri, cid, val, neg, cts, exp, sig) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?) 
             RETURNING id`,
            src, uri, cid || null, val, neg ? 1 : 0, cts, exp || null, sig
        ).next().value as { id: number } | undefined;

        if (!result) throw new Error("Failed to insert label");

        // Record as moderation event
        this.sql.exec(
            `INSERT INTO moderation_events (subject_uri, type, payload, created_by, created_at)
             VALUES (?, ?, ?, ?, ?)`,
            uri,
            "tools.ozone.moderation.defs#modEventLabel",
            JSON.stringify(neg 
                ? { createLabelVals: [], negateLabelVals: [val] } 
                : { createLabelVals: [val], negateLabelVals: [] }
            ),
            actorDid || src,
            cts
        );

        // Update subject status
        this.sql.exec(
            `INSERT INTO moderation_subjects (uri, type, cid, review_state, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(uri) DO UPDATE SET updated_at = excluded.updated_at`,
            uri,
            uri.startsWith("at://") ? "com.atproto.repo.strongRef" : "com.atproto.admin.defs#repoRef",
            cid || null,
            "tools.ozone.moderation.defs#reviewOpen",
            cts
        );

        // Broadcast within the DO (no RPC boundary, BytesWrapper is fine here)
        const formatted = formatLabel(signed);
        await this.broadcastLabel(result.id, formatted);

        // Return only a plain serializable value across the RPC boundary
        return { id: result.id };
    }

    async queryLabels(params: {
        uriPatterns: string[];
        sources: string[];
        cursor?: number;
        limit: number;
    }) {
        const { uriPatterns, sources, cursor, limit } = params;
        
        const conditions: string[] = [];
        const args: any[] = [];

        if (uriPatterns.length > 0 && !uriPatterns.includes("*")) {
            const patterns = uriPatterns.map(p => p.replace("*", "%"));
            conditions.push("(" + patterns.map(() => "uri LIKE ?").join(" OR ") + ")");
            args.push(...patterns);
        }

        if (sources.length > 0) {
            conditions.push(`src IN (${sources.map(() => "?").join(", ")})`);
            args.push(...sources);
        }

        if (cursor) {
            conditions.push("id > ?");
            args.push(cursor);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
        const query = `SELECT * FROM labels ${whereClause} ORDER BY id ASC LIMIT ?`;
        args.push(limit);

        const results = [...this.sql.exec(query, ...args)] as any[];

        // Build plain, structuredClone-safe objects (no BytesWrapper)
        const labels = results.map((row: any) => {
            const sigBytes: Uint8Array = row.sig instanceof Uint8Array
                ? row.sig
                : new Uint8Array(row.sig);
            const sigB64 = btoa(String.fromCharCode(...sigBytes));
            return {
                ver: 1,
                src: row.src,
                uri: row.uri,
                ...(row.cid ? { cid: row.cid } : {}),
                val: row.val,
                neg: Boolean(row.neg),
                cts: row.cts,
                ...(row.exp ? { exp: row.exp } : {}),
                sig: { $bytes: sigB64 },
            };
        });

        const nextCursor = results.length > 0 ? results[results.length - 1].id.toString() : "0";

        return { labels, cursor: nextCursor };
    }

    async createReport(data: CreateReportData, reportedBy: string): Promise<SavedReport> {
        const { reasonType, reason, subject } = data;
        const now = new Date().toISOString();

        const subjectUri = (subject as any).uri || (subject as any).did;
        const subjectType = (subject as any).uri ? "com.atproto.repo.strongRef" : "com.atproto.admin.defs#repoRef";

        // 1. Record in moderation_events
        this.sql.exec(
            `INSERT INTO moderation_events (subject_uri, type, payload, created_by, created_at)
             VALUES (?, ?, ?, ?, ?)`,
            subjectUri,
            "tools.ozone.moderation.defs#modEventReport",
            JSON.stringify({ reportType: reasonType, comment: reason }),
            reportedBy,
            now
        );

        // 2. Update moderation_subjects
        this.sql.exec(
            `INSERT INTO moderation_subjects (uri, type, cid, review_state, last_reported_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(uri) DO UPDATE SET 
                review_state = 'tools.ozone.moderation.defs#reviewOpen',
                last_reported_at = excluded.last_reported_at,
                updated_at = excluded.updated_at`,
            subjectUri,
            subjectType,
            (subject as any).cid || null,
            "tools.ozone.moderation.defs#reviewOpen",
            now,
            now
        );

        // 3. Legacy support: still insert into reports table for a while
        const result = this.sql.exec(
            `INSERT INTO reports (reason_type, reason, subject_type, subject_uri, subject_cid, reported_by, created_at, status) 
             VALUES (?, ?, ?, ?, ?, ?, ?, 'pending') 
             RETURNING id`,
            reasonType, 
            reason || null, 
            subjectType,
            subjectUri, 
            (subject as any).cid || null, 
            reportedBy, 
            now
        ).next().value as { id: number } | undefined;

        return {
            id: result?.id || 0,
            reasonType,
            reason,
            subject,
            reportedBy,
            createdAt: now,
            status: "pending"
        } as any;
    }

    async queryStatuses(params: {
        limit: number;
        cursor?: string;
    }): Promise<{ subjectStatuses: any[]; cursor?: string }> {
        const { limit, cursor } = params;
        let query = `SELECT * FROM moderation_subjects`;
        const args: any[] = [];
        
        if (cursor) {
            query += ` WHERE id < ?`;
            args.push(parseInt(cursor, 10));
        }
        
        // Use COALESCE(id, 0) in ORDER BY to handle cases where id column exists but is NULL for old rows
        query += ` ORDER BY updated_at DESC, id DESC LIMIT ?`;
        args.push(limit);

        const results = [...this.sql.exec(query, ...args)] as any[];
        
        const subjectStatuses = results.map((row: any) => {
            const uri = row.uri || "";
            const isAtUri = uri.startsWith("at://");
            
            return {
                id: row.id || 0,
                subject: {
                    $type: row.type || (isAtUri ? "com.atproto.repo.strongRef" : "com.atproto.admin.defs#repoRef"),
                    uri: isAtUri ? uri : undefined,
                    cid: row.cid || undefined,
                    did: isAtUri ? undefined : uri,
                },
                updatedAt: row.updated_at || new Date().toISOString(),
                lastReportedAt: row.last_reported_at || row.updated_at || new Date().toISOString(),
                reviewState: row.review_state || "tools.ozone.moderation.defs#reviewOpen",
            };
        });

        const nextCursor = (results.length > 0 && results[results.length - 1].id) 
            ? results[results.length - 1].id.toString() 
            : undefined;
            
        return { subjectStatuses, cursor: nextCursor };
    }

    async queryEvents(params: {
        subject?: string;
        types?: string[];
        limit: number;
        cursor?: string;
        sortDirection?: "asc" | "desc";
    }): Promise<{ events: any[]; cursor?: string }> {
        const { subject, types, limit, cursor, sortDirection = "desc" } = params;
        let query = `SELECT * FROM moderation_events`;
        const args: any[] = [];
        const conditions: string[] = [];

        if (subject) {
            conditions.push("subject_uri = ?");
            args.push(subject);
        }

        if (types && types.length > 0) {
            // Filter by types if provided
            const placeholders = types.map(() => "?").join(", ");
            conditions.push(`type IN (${placeholders})`);
            args.push(...types);
        }

        if (cursor) {
            // Standard cursor logic: find IDs before/after the cursor
            const op = sortDirection === "asc" ? ">" : "<";
            conditions.push(`id ${op} ?`);
            args.push(parseInt(cursor, 10));
        }

        if (conditions.length > 0) {
            query += " WHERE " + conditions.join(" AND ");
        }

        const order = sortDirection === "asc" ? "ASC" : "DESC";
        query += ` ORDER BY id ${order} LIMIT ?`;
        args.push(limit);

        console.log(`[SQL Debug] queryEvents: ${query} params: ${JSON.stringify(args)}`);
        const results = [...this.sql.exec(query, ...args)] as any[];
        console.log(`[SQL Debug] queryEvents found ${results.length} records`);

        const events = results.map((row: any) => {
            const payload = JSON.parse(row.payload || "{}");
            return {
                id: row.id,
                event: {
                    $type: row.type,
                    ...payload,
                },
                subject: {
                    // We don't store subject_type in events, but can infer or fetch.
                    // For now, infer from URI:
                    $type: row.subject_uri.startsWith("at://") ? "com.atproto.repo.strongRef" : "com.atproto.admin.defs#repoRef",
                    uri: row.subject_uri.startsWith("at://") ? row.subject_uri : undefined,
                    did: row.subject_uri.startsWith("at://") ? undefined : row.subject_uri,
                },
                createdBy: row.reported_by || row.created_by, // Backward compat
                createdAt: row.created_at,
            };
        });

        const nextCursor = results.length > 0 ? results[results.length - 1].id?.toString() : undefined;
        return { events, cursor: nextCursor };
    }

    async acknowledgeSubject(subjectUri: string, actorDid: string, notes?: string): Promise<void> {
        const now = new Date().toISOString();

        // 1. Record event
        this.sql.exec(
            `INSERT INTO moderation_events (subject_uri, type, payload, created_by, created_at)
             VALUES (?, ?, ?, ?, ?)`,
            subjectUri,
            "tools.ozone.moderation.defs#modEventAcknowledge",
            JSON.stringify({ comment: notes }),
            actorDid,
            now
        );

        // 2. Update subject status
        this.sql.exec(
            `UPDATE moderation_subjects SET 
                review_state = 'tools.ozone.moderation.defs#reviewClosed',
                updated_at = ?
             WHERE uri = ?`,
            now,
            subjectUri
        );

        // Legacy support
        this.sql.exec(
            `UPDATE reports SET status = 'acknowledged', notes = COALESCE(?, notes) 
             WHERE subject_uri = ? AND status = 'pending'`,
            notes || null,
            subjectUri
        );
    }

    async isModerator(did: string): Promise<boolean> {
        const result = this.sql.exec(`SELECT 1 FROM moderators WHERE did = ? AND disabled = 0`, did).next().value;
        return !!result;
    }

    async listModerators(): Promise<{ did: string; addedAt: string }[]> {
        const results = [...this.sql.exec(`SELECT * FROM moderators WHERE disabled = 0`)] as any[];
        return results.map(row => ({ did: row.did, addedAt: row.added_at }));
    }

    async listMembers(params: {
        limit: number;
        cursor?: string;
    }): Promise<{ members: any[]; cursor?: string }> {
        const { limit, cursor } = params;
        let query = `SELECT * FROM moderators`;
        const args: any[] = [];
        
        query += ` LIMIT ?`;
        args.push(limit);

        const results = [...this.sql.exec(query, ...args)] as any[];
        
        const members = results.map((row: any) => ({
            did: row.did,
            createdAt: row.added_at,
            updatedAt: row.added_at,
            role: row.role,
            disabled: Boolean(row.disabled),
        }));

        return { members };
    }

    async updateMember(params: {
        did: string;
        role?: string;
        disabled?: boolean;
    }): Promise<any> {
        const { did, role, disabled } = params;
        const sets: string[] = [];
        const args: any[] = [];

        if (role) {
            sets.push("role = ?");
            args.push(role);
        }
        if (disabled !== undefined) {
            sets.push("disabled = ?");
            args.push(disabled ? 1 : 0);
        }

        if (sets.length === 0) {
            const row = this.sql.exec(`SELECT * FROM moderators WHERE did = ?`, did).next().value;
            return { did: row.did, role: row.role, disabled: Boolean(row.disabled) };
        }

        args.push(did);
        const result = this.sql.exec(
            `UPDATE moderators SET ${sets.join(", ")} WHERE did = ? RETURNING *`,
            ...args
        ).next().value;

        if (!result) throw new Error("Member not found");

        return {
            did: result.did,
            role: result.role,
            disabled: Boolean(result.disabled),
            updatedAt: new Date().toISOString(),
        };
    }

    async addModerator(did: string): Promise<void> {
        this.sql.exec(`INSERT OR IGNORE INTO moderators (did, added_at) VALUES (?, ?)`, did, new Date().toISOString());
    }

    async removeModerator(did: string): Promise<void> {
        this.sql.exec(`DELETE FROM moderators WHERE did = ?`, did);
    }
}
