-- Live outreach.db contract. The desk maps these rows into pipeline stages.
-- email is the key. status and sales_tone_stage pick the stage.
-- outreach_events is the shop timeline. --init creates missing tables and does not alter existing ones.

CREATE TABLE IF NOT EXISTS outreach_contacts (
    email TEXT PRIMARY KEY,
    business_name TEXT NOT NULL,
    contact_name TEXT DEFAULT '',
    city TEXT DEFAULT '',
    trade TEXT DEFAULT '',
    website TEXT DEFAULT '',
    batch TEXT DEFAULT '',
    status TEXT NOT NULL CHECK(status IN (
        'contacted','skipped','replied','opted_out','client','pending_draft'
    )),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_attempt_date TEXT,
    sales_tone_stage INTEGER NOT NULL DEFAULT 0,
    replies INTEGER NOT NULL DEFAULT 0,
    last_reply_date TEXT,
    reply_summary TEXT DEFAULT '',
    opt_out_requested INTEGER NOT NULL DEFAULT 0,
    opt_out_date TEXT,
    skip_reason TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outreach_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK(event_type IN (
        'attempt','skip','reply','opt_out','note','pending_draft'
    )),
    event_date TEXT NOT NULL,
    subject TEXT DEFAULT '',
    tone_stage INTEGER DEFAULT 0,
    from_account TEXT DEFAULT '',
    details TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (email) REFERENCES outreach_contacts(email)
);
