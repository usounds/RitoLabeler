import type { Bytes, CanonicalResourceUri, Cid, Datetime, Did } from "@atcute/lexicons";

export type LabelSubject = { uri: string; cid?: never } | { uri: string; cid?: Cid };

/** Base unsigned label. */
export type UnsignedLabel = {
	$type?: "com.atproto.label.defs#label" | undefined;
	/** Optionally, a CID specifying the version of uri to label. */
	cid?: string | undefined;
	/** The creation date of the label. Must be in ISO 8601 format. */
	cts: Datetime;
	/** The expiration date of the label, if any. Must be in ISO 8601 format. */
	exp?: Datetime | undefined;
	/** Whether this label is negating a previous instance of this label applied to the same subject. */
	neg?: boolean | undefined;
	/** The DID of the actor who created this label. */
	src: string;
	/** The subject of the label. If labeling an account, this should be a DID. Otherwise, an AT URI. */
	uri: string;
	/** The label value. */
	val: string;
	/** The label version. Always 1. */
	ver?: number | undefined;
};

/** Data to create a label. */
export type CreateLabelData = Partial<Omit<UnsignedLabel, "$type" | "ver" | "cts" | "src">> & {
    uri: string;
    val: string;
    cts?: Datetime;
    src?: string;
};

/** Label to be inserted into database. */
export type SignedLabel = UnsignedLabel & { sig: Uint8Array };

/** Label to be emitted via websocket or XRPC response. */
export type FormattedLabel = UnsignedLabel & {
	src: Did;
	uri: Did | CanonicalResourceUri;
	sig: Bytes;
};

/** Label with id, returned from creation methods. */
export type SavedLabel = FormattedLabel & { id: number };

/** Report data */
export type CreateReportData = {
    reasonType: string;
    reason?: string;
    subject: { uri: string; cid?: string } | { did: string };
};

export type SavedReport = CreateReportData & {
    id: number;
    reportedBy: string;
    createdAt: string;
    status: string;
    notes?: string;
};

/** Moderator data */
export type Moderator = {
    did: string;
    addedAt: string;
};
