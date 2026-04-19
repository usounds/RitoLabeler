-- Labels Table
CREATE TABLE IF NOT EXISTS labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    src TEXT NOT NULL,
    uri TEXT NOT NULL,
    cid TEXT,
    val TEXT NOT NULL,
    neg BOOLEAN DEFAULT FALSE,
    cts DATETIME NOT NULL,
    exp DATETIME,
    sig BLOB
);

-- Reports Table
CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reason_type TEXT NOT NULL,
    reason TEXT,
    subject_type TEXT NOT NULL,
    subject_uri TEXT NOT NULL,
    subject_cid TEXT,
    reported_by TEXT NOT NULL,
    created_at DATETIME NOT NULL,
    status TEXT DEFAULT 'pending', -- pending, resolved, dismissed
    notes TEXT
);

-- Moderators Table
CREATE TABLE IF NOT EXISTS moderators (
    did TEXT PRIMARY KEY,
    added_at DATETIME NOT NULL
);
