import { describe, expect, it, vi, beforeEach } from "vitest";
import { LabelerSubscribers } from "../subscribers.js";

describe("LabelerSubscribers", () => {
	let state: any;
	let env: any;
	let subscribers: LabelerSubscribers;
	let mockSql: any;

	beforeEach(() => {
		mockSql = {
			exec: vi.fn().mockReturnValue({
				next: () => ({ value: { id: 1 } }),
				[Symbol.iterator]: function* () { yield* []; }
			})
		};
		state = { storage: { sql: mockSql } };
		env = { LABELER_SIGNING_KEY: "01".repeat(32), LABELER_DID: "did:plc:labeler" };
		subscribers = new LabelerSubscribers(state, env);
		mockSql.exec.mockClear();
	});

	it("saveLabel combinations", async () => {
        const uri = "at://did:plc:u/app.bsky.feed.post/1";
		await subscribers.saveLabel({ src: "did:plc:l", uri, val: "v", cts: "n", exp: "e", neg: true, cid: "c" }, "did:plc:m");
		await subscribers.saveLabel({ src: "did:plc:l", uri, val: "v", cts: "n" });
	});

	it("createReport combinations", async () => {
        const uri = "at://did:plc:u/app.bsky.feed.post/1";
		await subscribers.createReport({ reasonType: "s", subject: { uri, cid: "c" }, reason: "r" }, "r");
		await subscribers.createReport({ reasonType: "s", subject: { did: "did:u" } }, "r");
        mockSql.exec.mockReturnValueOnce({ next: () => ({ value: undefined }) }); // result?.id || 0 case
		await subscribers.createReport({ reasonType: "s", subject: { did: "did:u" } }, "r");
	});

	it("queryLabels exhaustive branches", async () => {
		await subscribers.queryLabels({ uriPatterns: ["*"], sources: ["s"], limit: 1 });
		await subscribers.queryLabels({ uriPatterns: ["a"], sources: [], cursor: 1, limit: 1 });
		await subscribers.queryLabels({ uriPatterns: [], sources: ["s1", "s2"], limit: 1 });
		await subscribers.queryLabels({ uriPatterns: [], sources: [], limit: 1 });
        // Case: labels mapping with BytesWrapper vs Uint8Array
        mockSql.exec.mockReturnValueOnce({ [Symbol.iterator]: function* () { yield { id: 1, src: "s", uri: "u", val: "v", neg: 0, cts: "n", sig: new Uint8Array([1]) }; } });
        await subscribers.queryLabels({ uriPatterns: [], sources: [], limit: 1 });
	});

	it("queryEvents exhaustive branches", async () => {
		await subscribers.queryEvents({ subject: "s", types: ["t1", "t2"], cursor: "1", sortDirection: "asc", limit: 1 });
		await subscribers.queryEvents({ cursor: "1", sortDirection: "desc", limit: 1 });
        await subscribers.queryEvents({ types: [], limit: 1 });
        mockSql.exec.mockReturnValueOnce({ [Symbol.iterator]: function* () { yield { id: 1, subject_uri: "at://a", type: "t", payload: null, reported_by: "d", created_at: "n" }; } });
		await subscribers.queryEvents({ limit: 1 });
        mockSql.exec.mockReturnValueOnce({ [Symbol.iterator]: function* () {} }); // results.length === 0 case
		await subscribers.queryEvents({ limit: 1 });
	});

    it("updateMember exhaustive branches", async () => {
        await subscribers.updateMember({ did: "d", role: "r", disabled: true });
        await subscribers.updateMember({ did: "d", role: "r" });
        await subscribers.updateMember({ did: "d", disabled: false });
        await subscribers.updateMember({ did: "d" });
        mockSql.exec.mockReturnValueOnce({ next: () => ({ value: undefined }) });
        await expect(subscribers.updateMember({ did: "d", role: "r" })).rejects.toThrow();
    });

    it("queryStatuses exhaustive branches", async () => {
        mockSql.exec.mockReturnValueOnce({ [Symbol.iterator]: function* () { yield { id: 1, uri: "at://a", type: "t", updated_at: "n", last_reported_at: "n", review_state: "s" }; } });
        await subscribers.queryStatuses({ limit: 1 });
        
        // Case: incomplete data
        mockSql.exec.mockReturnValueOnce({ [Symbol.iterator]: function* () { yield { uri: null }; } });
        await subscribers.queryStatuses({ limit: 1 });

        mockSql.exec.mockReturnValueOnce({ [Symbol.iterator]: function* () {} });
        await subscribers.queryStatuses({ cursor: "5", limit: 1 });
    });

    it("other methods", async () => {
        await subscribers.isModerator("d");
        await subscribers.listModerators();
        await subscribers.listMembers({ limit: 1 });
        await subscribers.addModerator("d");
        await subscribers.removeModerator("d");
        await subscribers.acknowledgeSubject("u", "actor", "n");
        await subscribers.acknowledgeSubject("u", "actor"); // notes undefined branch
    });

    it("broadcastLabel", async () => {
        const mockWs = { send: vi.fn() };
        (subscribers as any).sessions.add(mockWs);
        await subscribers.broadcastLabel(1, { ver: 1, src: "a", uri: "b", val: "c", neg: false, cts: "d", sig: { $bytes: "" } } as any);
    });
});
