CREATE TABLE brands (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  items TEXT NOT NULL CHECK (json_valid(items) AND json_array_length(items) > 0)
);

CREATE TABLE opening_checks (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brands(id),
  business_date TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  operator TEXT NOT NULL,
  answers TEXT NOT NULL CHECK (json_valid(answers))
);
CREATE INDEX opening_checks_by_day
  ON opening_checks (business_date, brand_id, submitted_at DESC);
