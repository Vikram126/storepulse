# Genie example questions

Eight questions with correct SQL for the tables in `storepulse.storepulse`.

- The daily data covers **2026-09-22 to 2026-12-20**. Questions use exact dates or "the latest date in the data", because the data does not move with the calendar.
- "Revenue" always means `net_revenue`, which is after discounts.
- `shifts` is restricted because it contains labor cost. Questions 7 and 8 need access to it.
- Questions 1 to 6 are examples for the **Store Performance** agent. Questions 7 and 8 are for **Labor and Staffing**.
- `genie/deploy.mjs` sends these questions and queries to the agents, so never add Stage 7 benchmark questions here.
- To run every query: `node data/run.mjs docs/genie-examples.md`

## 1. What was total revenue by region from 2026-09-22 to 2026-12-20?

Tables: `sales`, `stores`

```sql
SELECT st.region, sum(s.net_revenue) AS total_revenue
FROM storepulse.storepulse.sales s
JOIN storepulse.storepulse.stores st ON st.store_id = s.store_id
WHERE s.sale_date BETWEEN DATE'2026-09-22' AND DATE'2026-12-20'
GROUP BY st.region
ORDER BY total_revenue DESC;
```

## 2. Which 5 stores had the highest revenue in November 2026?

Tables: `sales`, `stores`

```sql
SELECT st.store_name, st.traffic_tier, sum(s.net_revenue) AS total_revenue
FROM storepulse.storepulse.sales s
JOIN storepulse.storepulse.stores st ON st.store_id = s.store_id
WHERE s.sale_date BETWEEN DATE'2026-11-01' AND DATE'2026-11-30'
GROUP BY st.store_id, st.store_name, st.traffic_tier
ORDER BY total_revenue DESC, st.store_name
LIMIT 5;
```

## 3. What is the average daily revenue per store on weekdays and weekends, by store format, from 2026-09-22 to 2026-12-20?

Tables: `sales`, `stores`

Add up each store's day first. Otherwise the average is per product, not per store.

```sql
WITH store_days AS (
  SELECT store_id, sale_date, sum(net_revenue) AS daily_revenue
  FROM storepulse.storepulse.sales
  WHERE sale_date BETWEEN DATE'2026-09-22' AND DATE'2026-12-20'
  GROUP BY store_id, sale_date
)
SELECT
  st.store_format,
  -- dayofweek: 1 is Sunday, 7 is Saturday
  round(avg(CASE WHEN dayofweek(d.sale_date) NOT IN (1, 7) THEN d.daily_revenue END), 2) AS weekday_average,
  round(avg(CASE WHEN dayofweek(d.sale_date) IN (1, 7) THEN d.daily_revenue END), 2) AS weekend_average
FROM store_days d
JOIN storepulse.storepulse.stores st ON st.store_id = d.store_id
GROUP BY st.store_format
ORDER BY st.store_format;
```

## 4. What was revenue by region on the latest date in the data?

Tables: `sales`, `stores`

```sql
SELECT s.sale_date, st.region, sum(s.net_revenue) AS total_revenue
FROM storepulse.storepulse.sales s
JOIN storepulse.storepulse.stores st ON st.store_id = s.store_id
WHERE s.sale_date = (SELECT max(sale_date) FROM storepulse.storepulse.sales)
GROUP BY s.sale_date, st.region
ORDER BY total_revenue DESC;
```

## 5. Which products lost the most revenue to stockouts from 2026-09-22 to 2026-12-20?

Tables: `inventory`, `sales`

Lost revenue is an estimate: unmet demand times the price after any discount.

```sql
SELECT
  i.product_name,
  count_if(i.is_stockout) AS stockout_count,
  sum(i.unmet_demand_units) AS unmet_units,
  round(sum(i.unmet_demand_units * s.unit_price * (1 - s.discount_rate)), 2) AS estimated_lost_revenue
FROM storepulse.storepulse.inventory i
JOIN storepulse.storepulse.sales s
  ON s.store_id = i.store_id
  AND s.sale_date = i.inventory_date
  AND s.product_name = i.product_name
WHERE i.inventory_date BETWEEN DATE'2026-09-22' AND DATE'2026-12-20'
GROUP BY i.product_name
ORDER BY estimated_lost_revenue DESC;
```

## 6. How did Oat Milk Latte sales and stockouts in the Midwest from 2026-11-09 to 2026-11-22 compare with the two weeks before?

Tables: `inventory`, `stores`

```sql
SELECT
  CASE WHEN i.inventory_date >= DATE'2026-11-09'
    THEN '2026-11-09 to 2026-11-22'
    ELSE '2026-10-26 to 2026-11-08'
  END AS period,
  sum(i.units_sold) AS units_sold,
  sum(i.unmet_demand_units) AS unmet_units,
  count_if(i.is_stockout) AS stockout_count,
  count(*) AS store_days
FROM storepulse.storepulse.inventory i
JOIN storepulse.storepulse.stores st ON st.store_id = i.store_id
WHERE st.region = 'Midwest'
  AND i.product_name = 'Oat Milk Latte'
  AND i.inventory_date BETWEEN DATE'2026-10-26' AND DATE'2026-11-22'
GROUP BY 1
ORDER BY 1;
```

## 7. Which 5 stores had the highest labor cost as a percentage of revenue in November 2026?

Tables: `shifts` (restricted), `sales`, `stores`

Total each table by store before joining. Joining the raw rows would count revenue once per shift.

```sql
WITH labor AS (
  SELECT store_id, sum(labor_cost) AS total_labor_cost
  FROM storepulse.storepulse.shifts
  WHERE shift_date BETWEEN DATE'2026-11-01' AND DATE'2026-11-30'
  GROUP BY store_id
),
revenue AS (
  SELECT store_id, sum(net_revenue) AS total_revenue
  FROM storepulse.storepulse.sales
  WHERE sale_date BETWEEN DATE'2026-11-01' AND DATE'2026-11-30'
  GROUP BY store_id
)
SELECT
  st.store_name,
  l.total_labor_cost,
  r.total_revenue,
  round(100 * l.total_labor_cost / r.total_revenue, 1) AS labor_percent
FROM labor l
JOIN revenue r ON r.store_id = l.store_id
JOIN storepulse.storepulse.stores st ON st.store_id = l.store_id
ORDER BY l.total_labor_cost / r.total_revenue DESC, st.store_name
LIMIT 5;
```

## 8. What percentage of shifts were understaffed in each region from 2026-09-22 to 2026-12-20?

Tables: `shifts` (restricted), `stores`

```sql
SELECT
  st.region,
  count(*) AS shift_count,
  count_if(sh.actual_staff < sh.scheduled_staff) AS understaffed_shifts,
  round(100 * count_if(sh.actual_staff < sh.scheduled_staff) / count(*), 1) AS understaffed_percent
FROM storepulse.storepulse.shifts sh
JOIN storepulse.storepulse.stores st ON st.store_id = sh.store_id
WHERE sh.shift_date BETWEEN DATE'2026-09-22' AND DATE'2026-12-20'
GROUP BY st.region
ORDER BY understaffed_percent DESC, st.region;
```
