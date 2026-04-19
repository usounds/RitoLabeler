import { describe, expect, it } from "vitest";
import { excludeNullish, frameToBytes } from "../util.js";

describe("excludeNullish", () => {
	it("removes null and undefined values", () => {
		const input = { a: 1, b: null, c: undefined, d: 0, e: false, f: "" };
		const expected = { a: 1, d: 0, e: false, f: "" };
		expect(excludeNullish(input)).toEqual(expected);
	});

    it("handles empty or all nullish objects", () => {
        expect(excludeNullish({})).toEqual({});
        expect(excludeNullish({ a: null, b: undefined })).toEqual({});
    });
});

describe("frameToBytes", () => {
	it("correctly encodes an error frame", () => {
		const body = { message: "error" };
		const result = frameToBytes("error", body);
		expect(result).toBeInstanceOf(Uint8Array);
	});

	it("correctly encodes a message frame", () => {
		const body = { data: "hello" };
		const t = "com.atproto.label.v1#label";
		const result = frameToBytes("message", body, t);
		expect(result).toBeInstanceOf(Uint8Array);
	});
});
