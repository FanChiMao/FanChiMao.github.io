-- Anonymous counters for what is read and used: article views and reads to the end, AI Lab tools
-- opened, models run, runs finished or failed. One row per Taiwan-time day, target and event;
-- nothing about the visitor (no identity, IP or user agent) is stored.
--   target  'article:<slug>', 'lab:<tool>' or 'lab:<tool>/<model or step>'
--   event   article: view | read      lab: open | run | done | fail
--   ms      total run time of the 'done' events (average = ms / n)

CREATE TABLE hits (
  day TEXT NOT NULL,
  target TEXT NOT NULL,
  event TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, target, event)
);
