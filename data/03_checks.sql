-- Checks the loaded data. run.mjs fails if any bad_rows value is not 0.

-- Row counts. bad_rows is the difference from the expected count.
SELECT 'stores has 50 rows' AS check_name, count(*) AS row_count, abs(count(*) - 50) AS bad_rows FROM storepulse.storepulse.stores
UNION ALL SELECT 'sales has 36,000 rows', count(*), abs(count(*) - 36000) FROM storepulse.storepulse.sales
UNION ALL SELECT 'shifts has 13,500 rows', count(*), abs(count(*) - 13500) FROM storepulse.storepulse.shifts
UNION ALL SELECT 'inventory has 36,000 rows', count(*), abs(count(*) - 36000) FROM storepulse.storepulse.inventory;

-- Rules every row must follow.
SELECT 'one stores row per store_id' AS check_name, count(*) - count(DISTINCT store_id) AS bad_rows FROM storepulse.storepulse.stores
UNION ALL SELECT 'one sales row per store, day and product', count(*) - count(DISTINCT sale_date, store_id, product_name) FROM storepulse.storepulse.sales
UNION ALL SELECT 'one shifts row per store, day and shift', count(*) - count(DISTINCT shift_date, store_id, shift_name) FROM storepulse.storepulse.shifts
UNION ALL SELECT 'one inventory row per store, day and product', count(*) - count(DISTINCT inventory_date, store_id, product_name) FROM storepulse.storepulse.inventory
UNION ALL SELECT 'every sales row has a store', count(*) FROM storepulse.storepulse.sales ANTI JOIN storepulse.storepulse.stores USING (store_id)
UNION ALL SELECT 'every shifts row has a store', count(*) FROM storepulse.storepulse.shifts ANTI JOIN storepulse.storepulse.stores USING (store_id)
UNION ALL SELECT 'every inventory row has a store', count(*) FROM storepulse.storepulse.inventory ANTI JOIN storepulse.storepulse.stores USING (store_id)
UNION ALL SELECT 'sales and inventory agree on units sold', count_if(s.units_sold IS DISTINCT FROM i.units_sold)
  FROM storepulse.storepulse.sales s FULL JOIN storepulse.storepulse.inventory i
  ON s.sale_date = i.inventory_date AND s.store_id = i.store_id AND s.product_name = i.product_name
UNION ALL SELECT 'stock adds up and sales never exceed stock', count_if(units_sold < 0 OR units_sold > opening_units OR closing_units <> opening_units - units_sold OR is_stockout <> (unmet_demand_units > 0) OR (is_stockout AND closing_units <> 0)) FROM storepulse.storepulse.inventory
UNION ALL SELECT 'revenue matches units, price and discount', count_if(net_revenue <> round(units_sold * unit_price * (1 - discount_rate), 2)) FROM storepulse.storepulse.sales
UNION ALL SELECT 'staffing and labor cost add up', count_if(actual_staff < 1 OR actual_staff > scheduled_staff OR labor_cost <> hours_worked * hourly_rate) FROM storepulse.storepulse.shifts
UNION ALL SELECT 'dates run from 2026-09-22 to 2026-12-20', count_if(first_day <> DATE'2026-09-22' OR last_day <> DATE'2026-12-20' OR day_count <> 90)
  FROM (SELECT min(sale_date) AS first_day, max(sale_date) AS last_day, count(DISTINCT sale_date) AS day_count FROM storepulse.storepulse.sales
        UNION ALL SELECT min(shift_date), max(shift_date), count(DISTINCT shift_date) FROM storepulse.storepulse.shifts
        UNION ALL SELECT min(inventory_date), max(inventory_date), count(DISTINCT inventory_date) FROM storepulse.storepulse.inventory);

-- Every table and column has a description, and every table states its classification.
SELECT 'tables missing a description or classification' AS check_name,
  count_if(comment IS NULL OR comment NOT LIKE 'Classification: %') AS bad_rows
FROM storepulse.information_schema.tables WHERE table_schema = 'storepulse'
UNION ALL
SELECT 'columns missing a description', count_if(comment IS NULL OR comment = '')
FROM storepulse.information_schema.columns WHERE table_schema = 'storepulse';

-- Fingerprint of all the data. It should be the same after every reload.
SELECT
  (SELECT sum(CAST(xxhash64(*) AS DECIMAL(38,0))) FROM storepulse.storepulse.stores) AS stores_hash,
  (SELECT sum(CAST(xxhash64(*) AS DECIMAL(38,0))) FROM storepulse.storepulse.sales) AS sales_hash,
  (SELECT sum(CAST(xxhash64(*) AS DECIMAL(38,0))) FROM storepulse.storepulse.shifts) AS shifts_hash,
  (SELECT sum(CAST(xxhash64(*) AS DECIMAL(38,0))) FROM storepulse.storepulse.inventory) AS inventory_hash;
