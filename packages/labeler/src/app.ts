import { Hono } from "hono";
import { LabelerSubscribers } from "./subscribers.js";
import { verifyJwt } from "../../core/src/crypto.js";
import { XRPCError } from "@atcute/xrpc-server";

export interface LabelerEnv {
    SUBSCRIBERS: DurableObjectNamespace<LabelerSubscribers>;
    LABELER_DID: string;
    LABELER_SIGNING_KEY: string;
    SIGNING_KEY?: string; // For PDS (Cirrus) integration
    PDS_SIGNING_KEY?: string; // Backward compatibility, mapped to SIGNING_KEY in integration.ts
}

import { cors } from "hono/cors";

declare const APP_VERSION: string;

export function createLabeler() {
    const app = new Hono<{ Bindings: LabelerEnv }>();

    app.use("*", cors());

    // Reject any request not starting with /xrpc/
    app.use("*", async (c, next) => {
        if (!c.req.path.startsWith("/xrpc/")) {
            return c.json({ error: "Forbidden" }, 403);
        }
        await next();
    });

    // Health check
    app.get("/xrpc/_health", (c) => c.json({ status: "ok", version: APP_VERSION, app: "Rito Labeler" }));

    // Helper to get the DO stub for the singleton instance
    function getStub(c: any) {
        const id = c.env.SUBSCRIBERS.idFromName("global");
        return c.env.SUBSCRIBERS.get(id);
    }

    // --- Auth Middleware Helper ---
    async function getAuthenticatedDid(c: any, lxm: string): Promise<string> {
        console.log(`[App Debug] Authenticating for lxm: ${lxm}`);
        const authHeader = c.req.header("Authorization");
        console.log(`[App Debug] Auth Header: ${authHeader?.slice(0, 20)}...`);

        if (!authHeader || (!authHeader.startsWith("Bearer ") && !authHeader.startsWith("DPoP "))) {
            console.log(`[App Debug] Invalid or missing Auth header`);
            throw new XRPCError({ status: 401, error: "AuthRequired", description: "Authorization header is required" });
        }
        const token = authHeader.replace(/^(Bearer|DPoP) /i, "");
        console.log(`[App Debug] Verifying JWT...`);
        const payload = await verifyJwt(token, c.env.LABELER_DID, lxm);
        console.log(`[App Debug] Verified: ${payload.iss}`);
        return payload.iss;
    }

    // --- Handlers ---

    app.get("/xrpc/com.atproto.label.queryLabels", async (c) => {
        const stub = getStub(c);
        const query = c.req.query();

        const uriPatterns = c.req.queries("uriPatterns") || [];
        const sources = c.req.queries("sources") || [];
        const cursor = query.cursor ? parseInt(query.cursor, 10) : undefined;
        const limit = query.limit ? Math.min(parseInt(query.limit, 10), 250) : 50;

        const result = await stub.queryLabels({ uriPatterns, sources, cursor, limit });
        return c.json(result);
    });

    app.post("/xrpc/tools.ozone.moderation.emitEvent", async (c) => {
        const actorDid = await getAuthenticatedDid(c, "tools.ozone.moderation.emitEvent");
        const stub = getStub(c);

        const isMod = actorDid === c.env.LABELER_DID || await stub.isModerator(actorDid);
        if (!isMod) {
            throw new XRPCError({ status: 403, error: "Forbidden", description: "Not authorized" });
        }

        const body = await c.req.json();
        const { event, subject, createdBy } = body;

        const uri = subject.$type === "com.atproto.admin.defs#repoRef" ? subject.did : subject.uri;
        const cid = subject.cid;

        if (event.$type === "tools.ozone.moderation.defs#modEventAcknowledge") {
            await stub.acknowledgeSubject(uri, actorDid, event.comment);
            return c.json({
                id: 0,
                event,
                subject,
                createdBy,
                createdAt: new Date().toISOString()
            });
        }

        if (event.$type !== "tools.ozone.moderation.defs#modEventLabel") {
            throw new XRPCError({ status: 400, error: "InvalidRequest", description: "Unsupported event type" });
        }

        const labelsConfig = {
            create: event.createLabelVals || [],
            negate: event.negateLabelVals || []
        };

        const createdLabels = [];

        for (const val of labelsConfig.create) {
            const label = await stub.saveLabel({
                src: c.env.LABELER_DID,
                uri,
                cid,
                val,
                neg: false,
                cts: new Date().toISOString()
            }, actorDid);
            createdLabels.push(label);
        }

        for (const val of labelsConfig.negate) {
            const label = await stub.saveLabel({
                src: c.env.LABELER_DID,
                uri,
                cid,
                val,
                neg: true,
                cts: new Date().toISOString()
            }, actorDid);
            createdLabels.push(label);
        }

        return c.json({
            id: createdLabels[0]?.id || 0,
            event,
            subject,
            createdBy,
            createdAt: new Date().toISOString()
        });
    });

    app.get("/xrpc/com.atproto.label.subscribeLabels", async (c) => {
        const stub = getStub(c);
        return stub.fetch(c.req.raw);
    });

    app.post("/xrpc/com.atproto.moderation.createReport", async (c) => {
        const actorDid = await getAuthenticatedDid(c, "com.atproto.moderation.createReport");
        const body = await c.req.json();
        const stub = getStub(c);

        const report = await stub.createReport(body, actorDid);
        return c.json(report);
    });

    app.get("/xrpc/tools.ozone.moderation.queryStatuses", async (c) => {
        const actorDid = await getAuthenticatedDid(c, "tools.ozone.moderation.queryStatuses");
        const stub = getStub(c);
        const isMod = actorDid === c.env.LABELER_DID || await stub.isModerator(actorDid);
        if (!isMod) throw new XRPCError({ status: 403, error: "Forbidden" });

        const query = c.req.query();
        const limit = query.limit ? Math.min(parseInt(query.limit, 10), 100) : 50;
        const cursor = query.cursor;

        const result = await stub.queryStatuses({ limit, cursor });
        return c.json(result);
        });

        app.get("/xrpc/tools.ozone.moderation.queryEvents", async (c) => {
        const actorDid = await getAuthenticatedDid(c, "tools.ozone.moderation.queryEvents");
        const stub = getStub(c);
        const isMod = actorDid === c.env.LABELER_DID || await stub.isModerator(actorDid);
        if (!isMod) throw new XRPCError({ status: 403, error: "Forbidden" });

        const query = c.req.query();
        const limit = query.limit ? Math.min(parseInt(query.limit, 10), 100) : 50;
        const cursor = query.cursor;
        const subject = query.subject;
        const types = c.req.queries("types");
        const sortDirection = query.sortDirection as "asc" | "desc" | undefined;

        const result = await stub.queryEvents({ subject, types, limit, cursor, sortDirection });
        return c.json(result);
        });
        app.get("/xrpc/tools.ozone.team.listMembers", async (c) => {        const actorDid = await getAuthenticatedDid(c, "tools.ozone.team.listMembers");
        const stub = getStub(c);
        const isMod = actorDid === c.env.LABELER_DID || await stub.isModerator(actorDid);
        if (!isMod) throw new XRPCError({ status: 403, error: "Forbidden" });

        const query = c.req.query();
        const limit = query.limit ? Math.min(parseInt(query.limit, 10), 100) : 50;
        const cursor = query.cursor;

        const result = await stub.listMembers({ limit, cursor });
        return c.json(result);
        });

        app.post("/xrpc/tools.ozone.team.updateMember", async (c) => {
        const actorDid = await getAuthenticatedDid(c, "tools.ozone.team.updateMember");
        // Only the labeler owner can update team members
        if (actorDid !== c.env.LABELER_DID) {
            throw new XRPCError({ status: 403, error: "Forbidden", description: "Only the labeler owner can update team members" });
        }
        const body = await c.req.json();
        const stub = getStub(c);
        const result = await stub.updateMember(body);
        return c.json(result);
        });

        app.onError((err, c) => {
        if (err instanceof XRPCError) {
            return c.json({ error: err.error, message: err.description }, err.status as any);
        }
        console.error(err);
        return c.json({ error: "InternalServerError", message: "An unknown error occurred" }, 500);
    });

    return app;
}
