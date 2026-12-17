-- DB102 Lab: MySQL Backup Strategies on Ubuntu Server
-- setup.sql — creates the lab database shopdb_backup_test (4 InnoDB tables, about 45 MB)
-- usage:  sudo mysql < setup.sql
-- The data is generated deterministically (no RAND()), so every student gets the same checksums.

DROP DATABASE IF EXISTS shopdb_backup_test;
CREATE DATABASE shopdb_backup_test;
USE shopdb_backup_test;
SET SESSION cte_max_recursion_depth = 1000000;

CREATE TABLE customers (
  id          INT PRIMARY KEY,
  full_name   VARCHAR(60)  NOT NULL,
  email       VARCHAR(100) NOT NULL,
  city        VARCHAR(30)  NOT NULL,
  created_at  DATETIME     NOT NULL,
  UNIQUE KEY uk_email (email)
) ENGINE=InnoDB;

CREATE TABLE products (
  id          INT PRIMARY KEY,
  sku         VARCHAR(20)   NOT NULL,
  name        VARCHAR(80)   NOT NULL,
  price       DECIMAL(10,2) NOT NULL,
  stock       INT           NOT NULL,
  UNIQUE KEY uk_sku (sku)
) ENGINE=InnoDB;

CREATE TABLE orders (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  customer_id  INT           NOT NULL,
  order_date   DATETIME      NOT NULL,
  status       VARCHAR(12)   NOT NULL,
  total        DECIMAL(12,2) NOT NULL,
  KEY idx_customer (customer_id),
  KEY idx_date (order_date)
) ENGINE=InnoDB;

CREATE TABLE order_items (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  order_id    INT           NOT NULL,
  product_id  INT           NOT NULL,
  qty         INT           NOT NULL,
  unit_price  DECIMAL(10,2) NOT NULL,
  note        VARCHAR(60)   NOT NULL,
  KEY idx_order (order_id),
  KEY idx_product (product_id)
) ENGINE=InnoDB;

-- 10,000 customers
INSERT INTO customers
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 10000)
SELECT n, CONCAT('Customer ', n), CONCAT('customer', n, '@shop.test'),
       ELT(1 + n % 6, 'Nablus', 'Ramallah', 'Hebron', 'Jenin', 'Amman', 'Irbid'),
       '2025-01-01' + INTERVAL n * 37 MINUTE
FROM s;

-- 2,000 products
INSERT INTO products
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 2000)
SELECT n, CONCAT('SKU-', LPAD(n, 5, '0')), CONCAT('Product ', n),
       5 + (n * 97) % 19500 / 100, 20 + (n * 13) % 480
FROM s;

-- 100,000 orders
INSERT INTO orders (id, customer_id, order_date, status, total)
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 100000)
SELECT n, 1 + (n * 7919) % 10000, '2025-06-01' + INTERVAL n * 4 MINUTE,
       ELT(1 + n % 4, 'paid', 'shipped', 'delivered', 'paid'), 10 + (n * 389) % 50000 / 100
FROM s;

-- 300,000 order items (3 per order)
INSERT INTO order_items (order_id, product_id, qty, unit_price, note)
SELECT o.id, 1 + (o.id * k.k * 131) % 2000, 1 + (o.id + k.k) % 3, 5 + (o.id * k.k) % 3000 / 100,
       CONCAT('line ', k.k, ' of order ', o.id)
FROM orders o
JOIN (SELECT 1 AS k UNION ALL SELECT 2 UNION ALL SELECT 3) k;

ANALYZE TABLE customers, products, orders, order_items;

-- add_orders(n): the shop keeps selling. Inserts n new orders in ONE transaction
-- (one INSERT … SELECT), so each call is one transaction in the binary log.
-- It touches only the orders table, never products.
DELIMITER //
CREATE PROCEDURE add_orders(IN n INT)
BEGIN
  SET SESSION cte_max_recursion_depth = GREATEST(n, 1000);
  INSERT INTO orders (customer_id, order_date, status, total)
  WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < n)
  SELECT 1 + (i * 7919) % 10000, NOW(), 'paid', 10 + (i * 389) % 50000 / 100
  FROM s;
END//
DELIMITER ;
