-- Read-only dashboard queries for the D1 dashboard SQL console or
--   wrangler d1 execute postlab-analytics --remote --command "..."
-- Run each statement separately.

-- Daily metrics (newest first)
SELECT
  day,
  estimated_unique_browsers,
  returning_browsers,
  png_exports,
  svg_exports,
  successful_exports,
  visitor_to_export_rate
FROM analytics_daily
ORDER BY day DESC
LIMIT 30;

-- Cumulative metrics since first tracked event
SELECT
  cumulative_estimated_unique_browsers,
  cumulative_returning_browsers,
  cumulative_png_exports,
  cumulative_svg_exports,
  cumulative_successful_exports,
  cumulative_visitor_to_export_rate
FROM analytics_summary;
