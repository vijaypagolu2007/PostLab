-- PostLab privacy-first analytics schema (D1 / SQLite).
--
-- Pseudonymous rows (visitors, events, visitor_days) are purged after the
-- configured retention window. Aggregate counters in daily_stats are kept
-- indefinitely and contain no identifiers.

CREATE TABLE visitors (
  visitor_hash TEXT PRIMARY KEY CHECK (length(visitor_hash) = 64),
  first_seen_day TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_day TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  exported INTEGER NOT NULL DEFAULT 0 CHECK (exported IN (0, 1)),
  first_export_day TEXT,
  exports_total INTEGER NOT NULL DEFAULT 0 CHECK (exports_total >= 0)
);

CREATE INDEX idx_visitors_expires_at ON visitors (expires_at);
CREATE INDEX idx_visitors_first_seen_day ON visitors (first_seen_day);
CREATE INDEX idx_visitors_exported ON visitors (exported);

CREATE TABLE events (
  event_id TEXT PRIMARY KEY,
  visitor_hash TEXT NOT NULL REFERENCES visitors (visitor_hash) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('visit', 'export_png', 'export_svg')),
  day TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX idx_events_expires_at ON events (expires_at);
CREATE INDEX idx_events_visitor_created ON events (visitor_hash, created_at);
CREATE INDEX idx_events_day_type ON events (day, event_type);

CREATE TABLE visitor_days (
  day TEXT NOT NULL,
  visitor_hash TEXT NOT NULL REFERENCES visitors (visitor_hash) ON DELETE CASCADE,
  is_new_browser INTEGER NOT NULL DEFAULT 0 CHECK (is_new_browser IN (0, 1)),
  is_returning INTEGER NOT NULL DEFAULT 0 CHECK (is_returning IN (0, 1)),
  is_new_returning INTEGER NOT NULL DEFAULT 0 CHECK (is_new_returning IN (0, 1)),
  has_export INTEGER NOT NULL DEFAULT 0 CHECK (has_export IN (0, 1)),
  is_new_exporter INTEGER NOT NULL DEFAULT 0 CHECK (is_new_exporter IN (0, 1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (day, visitor_hash)
);

CREATE INDEX idx_visitor_days_visitor ON visitor_days (visitor_hash);

CREATE TABLE daily_stats (
  day TEXT PRIMARY KEY,
  active_browsers INTEGER NOT NULL DEFAULT 0 CHECK (active_browsers >= 0),
  new_browsers INTEGER NOT NULL DEFAULT 0 CHECK (new_browsers >= 0),
  returning_browsers INTEGER NOT NULL DEFAULT 0 CHECK (returning_browsers >= 0),
  new_returning_browsers INTEGER NOT NULL DEFAULT 0 CHECK (new_returning_browsers >= 0),
  visit_events INTEGER NOT NULL DEFAULT 0 CHECK (visit_events >= 0),
  png_exports INTEGER NOT NULL DEFAULT 0 CHECK (png_exports >= 0),
  svg_exports INTEGER NOT NULL DEFAULT 0 CHECK (svg_exports >= 0),
  exporting_browsers INTEGER NOT NULL DEFAULT 0 CHECK (exporting_browsers >= 0),
  new_exporting_browsers INTEGER NOT NULL DEFAULT 0 CHECK (new_exporting_browsers >= 0),
  accepted_events INTEGER NOT NULL DEFAULT 0 CHECK (accepted_events >= 0)
);

-- Every accepted event inserts a visitor_days row once per UTC day.
-- Daily browser counters only change when that insert succeeds.
CREATE TRIGGER visitor_days_after_insert
AFTER INSERT ON visitor_days
BEGIN
  INSERT INTO daily_stats (
    day, active_browsers, new_browsers, returning_browsers, new_returning_browsers
  )
  VALUES (
    NEW.day,
    1,
    NEW.is_new_browser,
    NEW.is_returning,
    NEW.is_new_returning
  )
  ON CONFLICT(day) DO UPDATE SET
    active_browsers = active_browsers + 1,
    new_browsers = new_browsers + NEW.is_new_browser,
    returning_browsers = returning_browsers + NEW.is_returning,
    new_returning_browsers = new_returning_browsers + NEW.is_new_returning;
END;

-- Exporting browser counters only change on the 0 -> 1 transition for a
-- visitor-day. is_new_exporter marks the visitor's first export ever.
CREATE TRIGGER visitor_days_after_export
AFTER UPDATE OF has_export ON visitor_days
WHEN OLD.has_export = 0 AND NEW.has_export = 1
BEGIN
  UPDATE daily_stats
  SET
    exporting_browsers = exporting_browsers + 1,
    new_exporting_browsers = new_exporting_browsers + NEW.is_new_exporter
  WHERE day = NEW.day;
END;

-- Runs only for an inserted event: duplicate event_id inserts do not fire it.
CREATE TRIGGER events_after_insert
AFTER INSERT ON events
BEGIN
  UPDATE visitors
  SET
    last_seen_at = NEW.created_at,
    last_seen_day = NEW.day,
    expires_at = NEW.expires_at
  WHERE visitor_hash = NEW.visitor_hash;

  INSERT INTO visitor_days (
    day,
    visitor_hash,
    is_new_browser,
    is_returning,
    is_new_returning,
    has_export,
    is_new_exporter,
    created_at
  )
  SELECT
    NEW.day,
    NEW.visitor_hash,
    CASE
      WHEN (SELECT COUNT(*) FROM visitor_days WHERE visitor_hash = NEW.visitor_hash) = 0 THEN 1
      ELSE 0
    END,
    CASE WHEN v.first_seen_day < NEW.day THEN 1 ELSE 0 END,
    CASE
      WHEN v.first_seen_day < NEW.day
        AND (SELECT COUNT(*) FROM visitor_days WHERE visitor_hash = NEW.visitor_hash) = 1 THEN 1
      ELSE 0
    END,
    0,
    0,
    NEW.created_at
  FROM visitors v
  WHERE v.visitor_hash = NEW.visitor_hash
  ON CONFLICT(day, visitor_hash) DO NOTHING;

  INSERT INTO daily_stats (
    day, visit_events, png_exports, svg_exports, accepted_events
  )
  VALUES (
    NEW.day,
    CASE WHEN NEW.event_type = 'visit' THEN 1 ELSE 0 END,
    CASE WHEN NEW.event_type = 'export_png' THEN 1 ELSE 0 END,
    CASE WHEN NEW.event_type = 'export_svg' THEN 1 ELSE 0 END,
    1
  )
  ON CONFLICT(day) DO UPDATE SET
    visit_events = visit_events + excluded.visit_events,
    png_exports = png_exports + excluded.png_exports,
    svg_exports = svg_exports + excluded.svg_exports,
    accepted_events = accepted_events + excluded.accepted_events;

  UPDATE visitor_days
  SET
    has_export = 1,
    is_new_exporter = CASE
      WHEN (SELECT exported FROM visitors WHERE visitor_hash = NEW.visitor_hash) = 0 THEN 1
      ELSE 0
    END
  WHERE day = NEW.day
    AND visitor_hash = NEW.visitor_hash
    AND has_export = 0
    AND NEW.event_type IN ('export_png', 'export_svg');

  UPDATE visitors
  SET
    exported = 1,
    first_export_day = COALESCE(first_export_day, NEW.day),
    exports_total = exports_total + 1
  WHERE visitor_hash = NEW.visitor_hash
    AND NEW.event_type IN ('export_png', 'export_svg');
END;

CREATE VIEW analytics_daily AS
SELECT
  day,
  active_browsers AS estimated_unique_browsers,
  new_browsers AS new_estimated_browsers,
  returning_browsers,
  new_returning_browsers,
  visit_events,
  png_exports,
  svg_exports,
  (png_exports + svg_exports) AS successful_exports,
  exporting_browsers AS estimated_exporting_browsers,
  new_exporting_browsers,
  accepted_events,
  CASE
    WHEN active_browsers > 0
      THEN ROUND(1.0 * exporting_browsers / active_browsers, 6)
    ELSE NULL
  END AS visitor_to_export_rate
FROM daily_stats
ORDER BY day;

CREATE VIEW analytics_summary AS
SELECT
  COALESCE(SUM(new_browsers), 0) AS cumulative_estimated_unique_browsers,
  COALESCE(SUM(new_returning_browsers), 0) AS cumulative_returning_browsers,
  COALESCE(SUM(png_exports), 0) AS cumulative_png_exports,
  COALESCE(SUM(svg_exports), 0) AS cumulative_svg_exports,
  COALESCE(SUM(png_exports + svg_exports), 0) AS cumulative_successful_exports,
  COALESCE(SUM(new_exporting_browsers), 0) AS cumulative_estimated_exporting_browsers,
  CASE
    WHEN COALESCE(SUM(new_browsers), 0) > 0
      THEN ROUND(1.0 * COALESCE(SUM(new_exporting_browsers), 0) / SUM(new_browsers), 6)
    ELSE NULL
  END AS cumulative_visitor_to_export_rate
FROM daily_stats;
