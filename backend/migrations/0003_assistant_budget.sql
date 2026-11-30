CREATE TABLE assistant_budget (
  day TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('gemini', 'workers-ai')),
  calls INTEGER NOT NULL CHECK (calls > 0),
  PRIMARY KEY (day, provider)
);
