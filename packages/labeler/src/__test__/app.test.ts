import { describe, expect, it, vi, beforeEach } from "vitest";
import { createLabeler } from "../app.js";
import { XRPCError } from "@atcute/xrpc-server";
import * as crypto from "../../../cli/src/core/crypto.js";

vi.mock("../../../cli/src/core/crypto.js", async (importOriginal) => {
	const mod = await importOriginal<any>();
	return {
		...mod,
		verifyJwt: vi.fn(),
	};
});

describe("app", () => {
	let app: any;
	let mockStub: any;

	beforeEach(() => {
		mockStub = {
			queryLabels: vi.fn().mockResolvedValue({ labels: [], cursor: "0" }),
			isModerator: vi.fn().mockResolvedValue(true),
			saveLabel: vi.fn().mockResolvedValue({ id: 1 }),
			createReport: vi.fn().mockResolvedValue({ id: 1, status: "pending" }),
			queryStatuses: vi.fn().mockResolvedValue({ subjectStatuses: [] }),
			listMembers: vi.fn().mockResolvedValue({ members: [] }),
			updateMember: vi.fn().mockResolvedValue({ success: true }),
			acknowledgeSubject: vi.fn().mockResolvedValue(undefined),
			queryEvents: vi.fn().mockResolvedValue({ events: [] }),
			fetch: vi.fn().mockResolvedValue(new Response())
		};
		const env = {
			SUBSCRIBERS: { idFromName: vi.fn().mockReturnValue({}), get: vi.fn().mockReturnValue(mockStub) },
			LABELER_DID: "did:plc:labeler",
			LABELER_SIGNING_KEY: "01".repeat(32)
		};
		app = createLabeler();
		app.env = env;
        (crypto.verifyJwt as any).mockResolvedValue({ iss: "did:plc:labeler", aud: "did:plc:labeler", exp: 9e12 });
	});

	const request = (path: string, method = "GET", body: any = null, headers: any = {}) => {
		return app.request(path, { method, headers, body: body ? JSON.stringify(body) : null }, app.env);
	};

    it("covers all query params branches in app.ts", async () => {
        const auth = { "Authorization": "Bearer t" };
        await request("/xrpc/com.atproto.label.queryLabels?uriPatterns=a&sources=s&limit=1&cursor=1");
        await request("/xrpc/com.atproto.label.queryLabels");
        await request("/xrpc/tools.ozone.moderation.queryStatuses?limit=1&cursor=c", "GET", null, auth);
        await request("/xrpc/tools.ozone.moderation.queryStatuses", "GET", null, auth);
        await request("/xrpc/tools.ozone.moderation.queryEvents?subject=s&types=a&limit=1&cursor=c&sortDirection=asc", "GET", null, auth);
        await request("/xrpc/tools.ozone.moderation.queryEvents", "GET", null, auth);
        await request("/xrpc/tools.ozone.team.listMembers?limit=1&cursor=c", "GET", null, auth);
        await request("/xrpc/tools.ozone.team.listMembers", "GET", null, auth);
    });

    it("covers all emitEvent branches in app.ts", async () => {
        const auth = { "Authorization": "Bearer t" };
        await request("/xrpc/tools.ozone.moderation.emitEvent", "POST", {
            event: { $type: "tools.ozone.moderation.defs#modEventAcknowledge", comment: "c" },
            subject: { $type: "com.atproto.admin.defs#repoRef", did: "d" }
        }, auth);
        await request("/xrpc/tools.ozone.moderation.emitEvent", "POST", {
            event: { $type: "tools.ozone.moderation.defs#modEventLabel", createLabelVals: ["a"] },
            subject: { $type: "com.atproto.admin.defs#repoRef", did: "d" }
        }, auth);
        await request("/xrpc/tools.ozone.moderation.emitEvent", "POST", {
            event: { $type: "tools.ozone.moderation.defs#modEventLabel", negateLabelVals: ["a"] },
            subject: { $type: "com.atproto.repo.strongRef", uri: "at://a", cid: "c" }
        }, auth);
        const res = await request("/xrpc/tools.ozone.moderation.emitEvent", "POST", {
            event: { $type: "unknown" }, subject: { $type: "com.atproto.admin.defs#repoRef", did: "d" }
        }, auth);
        expect(res.status).toBe(400);
    });

    it("covers all auth and owner branches in app.ts", async () => {
        expect((await request("/xrpc/tools.ozone.team.listMembers")).status).toBe(401);
        expect((await request("/xrpc/tools.ozone.team.listMembers", "GET", null, { "Authorization": "Basic 1" })).status).toBe(401);
        (crypto.verifyJwt as any).mockResolvedValueOnce({ iss: "stranger", aud: "did:plc:labeler", exp: 9e12 });
        mockStub.isModerator.mockResolvedValueOnce(false);
        expect((await request("/xrpc/tools.ozone.moderation.queryStatuses", "GET", null, { "Authorization": "Bearer t" })).status).toBe(403);
        (crypto.verifyJwt as any).mockResolvedValueOnce({ iss: "did:plc:mod", aud: "did:plc:labeler", exp: 9e12 });
        expect((await request("/xrpc/tools.ozone.team.updateMember", "POST", { did: "d" }, { "Authorization": "Bearer t" })).status).toBe(403);
    });

    it("covers error and infrastructure branches in app.ts", async () => {
        mockStub.queryLabels.mockRejectedValueOnce(new XRPCError({ status: 418, error: "Teapot" }));
        expect((await request("/xrpc/com.atproto.label.queryLabels")).status).toBe(418);
        mockStub.queryLabels.mockRejectedValueOnce(new Error("Epic fail"));
        expect((await request("/xrpc/com.atproto.label.queryLabels")).status).toBe(500);
        expect((await request("/foo")).status).toBe(403);
        const res = await request("/xrpc/_health");
        expect(res.status).toBe(200);
        const body = (await res.json()) as any;
        expect(body.version).toBe("0.0.0-test");
        expect((await request("/xrpc/com.atproto.label.subscribeLabels")).status).toBe(200);
    });

    it("covers createReport branches in app.ts", async () => {
        await request("/xrpc/com.atproto.moderation.createReport", "POST", { reasonType: "s", subject: { did: "d" } }, { "Authorization": "Bearer t" });
    });
});
