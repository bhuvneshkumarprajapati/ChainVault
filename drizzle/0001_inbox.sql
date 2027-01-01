CREATE TABLE inquiries (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 recipient TEXT NOT NULL,
 sender TEXT NOT NULL,
 email TEXT NOT NULL,
 message TEXT NOT NULL,
 createdAt INTEGER NOT NULL,
 resolvedAt INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX inquiries_by_recipient ON inquiries (recipient, id DESC);
--> statement-breakpoint
CREATE TABLE lookup_totals (
 issuer TEXT NOT NULL,
 day INTEGER NOT NULL,
 checks INTEGER NOT NULL,
 PRIMARY KEY (issuer, day)
);
