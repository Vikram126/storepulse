-- Creates the catalog, the schema and four empty tables with descriptions.
-- Re-running this empties the tables, so run 02_load.sql straight after it.

CREATE CATALOG IF NOT EXISTS storepulse
COMMENT 'StorePulse portfolio project: synthetic data for a fictional coffee chain.';

CREATE SCHEMA IF NOT EXISTS storepulse.storepulse
COMMENT 'Synthetic store, sales, staffing and inventory data for a fictional coffee chain. Daily data covers 2026-09-22 to 2026-12-20.';

CREATE OR REPLACE TABLE storepulse.storepulse.stores (
  store_id     INT    NOT NULL COMMENT 'Unique store number, 1 to 50. Joins to store_id in sales, shifts and inventory.',
  store_name   STRING NOT NULL COMMENT 'Store display name: city plus location, for example Chicago Riverside.',
  city         STRING NOT NULL COMMENT 'City the store is in. There are 5 stores in each of 10 cities.',
  region       STRING NOT NULL COMMENT 'Sales region: Northeast, Midwest, South or West.',
  store_format STRING NOT NULL COMMENT 'Type of location: Downtown, Suburban, Campus or Drive-thru. Drives the weekday pattern.',
  traffic_tier STRING NOT NULL COMMENT 'How busy the store normally is: High (10 stores), Medium (25 stores) or Low (15 stores).',
  opening_date DATE   NOT NULL COMMENT 'Date the store first opened. Always before the daily data begins.'
)
COMMENT 'Classification: Internal. One row per store in the fictional coffee chain (50 stores). Reference data for the daily tables, which cover 2026-09-22 to 2026-12-20. Synthetic data.';

CREATE OR REPLACE TABLE storepulse.storepulse.sales (
  sale_date     DATE          NOT NULL COMMENT 'Calendar day of the sales, 2026-09-22 to 2026-12-20.',
  store_id      INT           NOT NULL COMMENT 'Store that made the sales. Joins to stores.store_id.',
  product_name  STRING        NOT NULL COMMENT 'Product sold, one of 8. Same names as inventory.product_name.',
  category      STRING        NOT NULL COMMENT 'Product category: Drink or Food.',
  units_sold    INT           NOT NULL COMMENT 'Number of units (servings) sold that day. Equals inventory.units_sold.',
  unit_price    DECIMAL(6,2)  NOT NULL COMMENT 'List price of one unit in US dollars, before any discount.',
  discount_rate DECIMAL(4,2)  NOT NULL COMMENT 'Discount applied, as a fraction: 0.10 means 10 percent off, 0.00 means none.',
  net_revenue   DECIMAL(10,2) NOT NULL COMMENT 'Revenue in US dollars after discount: units_sold * unit_price * (1 - discount_rate).'
)
COMMENT 'Classification: Internal. Daily sales, one row per store, day and product. Covers 2026-09-22 to 2026-12-20 (90 days). Synthetic data.';

CREATE OR REPLACE TABLE storepulse.storepulse.shifts (
  shift_date      DATE          NOT NULL COMMENT 'Calendar day of the shift, 2026-09-22 to 2026-12-20.',
  store_id        INT           NOT NULL COMMENT 'Store the shift was worked at. Joins to stores.store_id.',
  shift_name      STRING        NOT NULL COMMENT 'Morning (06:00 to 11:00), Midday (11:00 to 16:00) or Evening (16:00 to 21:00).',
  scheduled_staff INT           NOT NULL COMMENT 'Number of people planned for the shift.',
  actual_staff    INT           NOT NULL COMMENT 'Number of people who worked. The shift was understaffed if this is below scheduled_staff.',
  hours_worked    DECIMAL(6,2)  NOT NULL COMMENT 'Total hours worked by everyone on the shift. Each person works 5 hours.',
  hourly_rate     DECIMAL(6,2)  NOT NULL COMMENT 'Average pay per hour in US dollars. Set by region.',
  labor_cost      DECIMAL(10,2) NOT NULL COMMENT 'Labor cost of the shift in US dollars: hours_worked * hourly_rate.'
)
COMMENT 'Classification: Restricted, because it contains labor cost. Staffing totals, one row per store, day and shift, with no employee details. Covers 2026-09-22 to 2026-12-20 (90 days). Synthetic data.';

CREATE OR REPLACE TABLE storepulse.storepulse.inventory (
  inventory_date     DATE    NOT NULL COMMENT 'Calendar day of the stock record, 2026-09-22 to 2026-12-20.',
  store_id           INT     NOT NULL COMMENT 'Store holding the stock. Joins to stores.store_id.',
  product_name       STRING  NOT NULL COMMENT 'Product in stock, one of 8. Same names as sales.product_name.',
  opening_units      INT     NOT NULL COMMENT 'Units (servings) available at opening, after the morning delivery. Set fresh each day, not carried over from closing_units.',
  units_sold         INT     NOT NULL COMMENT 'Units sold that day. Never more than opening_units. Equals sales.units_sold.',
  closing_units      INT     NOT NULL COMMENT 'Units left at closing: opening_units - units_sold.',
  unmet_demand_units INT     NOT NULL COMMENT 'Estimated extra units customers wanted after the product ran out. 0 if there was enough stock.',
  is_stockout        BOOLEAN NOT NULL COMMENT 'True if the product ran out and some demand was not met (unmet_demand_units above 0).'
)
COMMENT 'Classification: Internal. Daily stock and shortages, one row per store, day and product. Covers 2026-09-22 to 2026-12-20 (90 days). Synthetic data.';
