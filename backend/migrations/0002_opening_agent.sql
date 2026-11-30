CREATE TABLE opening_schedule (
  brand_id TEXT NOT NULL REFERENCES brands(id),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  deadline_minute INTEGER NOT NULL CHECK (deadline_minute BETWEEN 0 AND 1439),
  PRIMARY KEY (brand_id, weekday)
);

CREATE TABLE opening_alerts (
  brand_id TEXT NOT NULL REFERENCES brands(id),
  business_date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('critical', 'missing', 'risk', 'hypothesis')),
  message TEXT NOT NULL,
  detected_at TEXT NOT NULL,
  PRIMARY KEY (brand_id, business_date, kind)
);
