-- Fills the four tables. INSERT OVERWRITE replaces old rows, so it is safe to re-run.
--
-- "Random" numbers come from hashing a fixed seed (42), a label and the row's key:
--   pmod(xxhash64(seed, 'label', key), 1000000) / 1e6   gives a number from 0 up to 1
-- The same key always gives the same number, so every run produces identical data.

-- 1. Stores: 10 cities x 5 locations = 50 stores.
INSERT OVERWRITE storepulse.storepulse.stores
WITH cities AS (
  SELECT * FROM VALUES
    (0, 'Boston', 'Northeast'), (1, 'Philadelphia', 'Northeast'),
    (2, 'Chicago', 'Midwest'), (3, 'Columbus', 'Midwest'), (4, 'Minneapolis', 'Midwest'),
    (5, 'Atlanta', 'South'), (6, 'Austin', 'South'), (7, 'Nashville', 'South'),
    (8, 'Denver', 'West'), (9, 'Portland', 'West')
  AS t(city_no, city, region)
),
locations AS (
  SELECT * FROM VALUES
    (1, 'Main Street', 'Downtown'), (2, 'Market Square', 'Downtown'),
    (3, 'Riverside', 'Suburban'), (4, 'University', 'Campus'), (5, 'Airport Road', 'Drive-thru')
  AS t(location_no, location, store_format)
),
numbered AS (
  SELECT 42 AS seed, city_no * 5 + location_no AS store_id, *
  FROM cities CROSS JOIN locations
),
ranked AS (
  SELECT *, row_number() OVER (ORDER BY xxhash64(seed, 'tier', store_id), store_id) AS tier_rank
  FROM numbered
)
SELECT
  store_id,
  concat(city, ' ', location),
  city,
  region,
  store_format,
  CASE WHEN tier_rank <= 10 THEN 'High' WHEN tier_rank <= 35 THEN 'Medium' ELSE 'Low' END,
  date_add(DATE'2014-01-01', CAST(pmod(xxhash64(seed, 'opened', store_id), 4000) AS INT))
FROM ranked;

-- 2. Inventory: work out demand, then stock, then what could actually be sold.
INSERT OVERWRITE storepulse.storepulse.inventory
WITH products AS (
  -- base_units = normal daily demand at a Medium store
  SELECT * FROM VALUES
    ('Drip Coffee', 200), ('Latte', 125), ('Oat Milk Latte', 60), ('Cold Brew', 70),
    ('Matcha Latte', 28), ('Butter Croissant', 55), ('Blueberry Muffin', 45), ('Breakfast Sandwich', 65)
  AS t(product_name, base_units)
),
days AS (
  SELECT explode(sequence(DATE'2026-09-22', DATE'2026-12-20')) AS d
),
grid AS (
  SELECT 42 AS seed, s.*, p.*, d, dayofweek(d) IN (1, 7) AS is_weekend
  FROM storepulse.storepulse.stores s CROSS JOIN products p CROSS JOIN days
),
expected AS (
  -- Demand we would expect before day-to-day randomness.
  SELECT *,
    base_units
    * CASE traffic_tier WHEN 'High' THEN 1.9 WHEN 'Medium' THEN 1.0 ELSE 0.5 END
    * CASE
        WHEN store_format = 'Downtown'   THEN IF(is_weekend, 0.60, 1.15)
        WHEN store_format = 'Suburban'   THEN IF(is_weekend, 1.35, 0.90)
        WHEN store_format = 'Campus'     THEN IF(is_weekend, 0.55, 1.15)
        WHEN store_format = 'Drive-thru' THEN IF(is_weekend, 0.95, 1.05)
      END
    -- Friday is a little busier everywhere.
    * IF(dayofweek(d) = 6, 1.08, 1.0)
    -- Cold brew fades from 1.3x to 0.7x as the weather gets colder.
    * IF(product_name = 'Cold Brew', 1.3 - 0.6 * datediff(d, DATE'2026-09-22') / 89, 1.0)
    -- Thanksgiving is quiet, and campuses empty out for the winter break.
    * IF(d = DATE'2026-11-26', 0.4, 1.0)
    * IF(store_format = 'Campus' AND d >= DATE'2026-12-12', 0.45, 1.0)
    AS expected_units
  FROM grid
),
stocked AS (
  SELECT *,
    -- Actual demand: the whole store varies by 12% each day, and each product by a further 10%.
    CAST(round(expected_units
      * (0.88 + 0.24 * pmod(xxhash64(seed, 'store_day', store_id, d), 1000000) / 1e6)
      * (0.90 + 0.20 * pmod(xxhash64(seed, 'demand', store_id, d, product_name), 1000000) / 1e6)
    ) AS INT) AS demand_units,
    -- Stock is normally 15% to 50% above expected demand, unless a delivery falls short.
    CAST(ceil(expected_units * CASE
      -- Story: oat milk supply problem in the Midwest for two weeks in November.
      WHEN product_name = 'Oat Milk Latte' AND region = 'Midwest'
           AND d BETWEEN DATE'2026-11-09' AND DATE'2026-11-22'
        THEN 0.25 + 0.25 * pmod(xxhash64(seed, 'stock', store_id, d, product_name), 1000000) / 1e6
      -- About 2% of all other deliveries are short.
      WHEN pmod(xxhash64(seed, 'short_delivery', store_id, d, product_name), 1000000) / 1e6 < 0.02
        THEN 0.40 + 0.30 * pmod(xxhash64(seed, 'stock', store_id, d, product_name), 1000000) / 1e6
      ELSE 1.15 + 0.35 * pmod(xxhash64(seed, 'stock', store_id, d, product_name), 1000000) / 1e6
    END) AS INT) AS opening_units
  FROM expected
)
SELECT
  d,
  store_id,
  product_name,
  opening_units,
  least(demand_units, opening_units),
  opening_units - least(demand_units, opening_units),
  greatest(demand_units - opening_units, 0),
  demand_units > opening_units
FROM stocked;

-- 3. Sales: take units from inventory so the two tables always agree, then add prices.
INSERT OVERWRITE storepulse.storepulse.sales
WITH prices AS (
  SELECT * FROM VALUES
    ('Drip Coffee', 'Drink', 3.25), ('Latte', 'Drink', 4.95), ('Oat Milk Latte', 'Drink', 5.75),
    ('Cold Brew', 'Drink', 4.50), ('Matcha Latte', 'Drink', 5.50), ('Butter Croissant', 'Food', 3.75),
    ('Blueberry Muffin', 'Food', 3.50), ('Breakfast Sandwich', 'Food', 6.25)
  AS t(product_name, category, unit_price)
),
priced AS (
  SELECT i.*, p.category, p.unit_price,
    -- About 8% of store days have a 10% discount on everything.
    IF(pmod(xxhash64(42, 'promo', i.store_id, i.inventory_date), 1000000) / 1e6 < 0.08, 0.10, 0.00) AS discount_rate
  FROM storepulse.storepulse.inventory i JOIN prices p ON p.product_name = i.product_name
)
SELECT
  inventory_date, store_id, product_name, category, units_sold, unit_price, discount_rate,
  round(units_sold * unit_price * (1 - discount_rate), 2)
FROM priced;

-- 4. Shifts: three per store per day.
INSERT OVERWRITE storepulse.storepulse.shifts
WITH shift_types AS (
  SELECT * FROM VALUES
    ('Morning', 7, 5, 3), ('Midday', 5, 4, 2), ('Evening', 4, 3, 2)
  AS t(shift_name, high_staff, medium_staff, low_staff)
),
days AS (
  SELECT explode(sequence(DATE'2026-09-22', DATE'2026-12-20')) AS d
),
planned AS (
  SELECT d, store_id, shift_name,
    CASE region WHEN 'Northeast' THEN 19.00 WHEN 'West' THEN 18.50 WHEN 'Midwest' THEN 17.00 ELSE 16.00 END AS hourly_rate,
    -- Suburban stores add a person at weekends, downtown stores drop one (never below 2).
    greatest(2,
      CASE traffic_tier WHEN 'High' THEN high_staff WHEN 'Medium' THEN medium_staff ELSE low_staff END
      + CASE WHEN dayofweek(d) NOT IN (1, 7) THEN 0
             WHEN store_format = 'Suburban' THEN 1
             WHEN store_format = 'Downtown' THEN -1
             ELSE 0 END
    ) AS scheduled_staff,
    pmod(xxhash64(42, 'absence', store_id, d, shift_name), 1000000) / 1e6 AS absence_roll
  FROM storepulse.storepulse.stores CROSS JOIN shift_types CROSS JOIN days
),
worked AS (
  -- 2% of shifts lose two people, a further 10% lose one. At least one person always works.
  SELECT *,
    greatest(1, scheduled_staff - CASE WHEN absence_roll < 0.02 THEN 2 WHEN absence_roll < 0.12 THEN 1 ELSE 0 END) AS actual_staff
  FROM planned
)
SELECT
  d, store_id, shift_name, scheduled_staff, actual_staff,
  actual_staff * 5, hourly_rate, actual_staff * 5 * hourly_rate
FROM worked;
