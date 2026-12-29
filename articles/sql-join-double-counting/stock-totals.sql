-- 在空的 SQLite 内存数据库中运行。数量单位为件。
PRAGMA foreign_keys = ON;

CREATE TABLE item (
    sku TEXT NOT NULL PRIMARY KEY
);

CREATE TABLE receipt (
    id  INTEGER PRIMARY KEY,
    sku TEXT NOT NULL REFERENCES item(sku),
    qty INTEGER NOT NULL CHECK (qty > 0)
);

CREATE TABLE shipment (
    id  INTEGER PRIMARY KEY,
    sku TEXT NOT NULL REFERENCES item(sku),
    qty INTEGER NOT NULL CHECK (qty > 0)
);

INSERT INTO item (sku) VALUES ('A'), ('B'), ('C'), ('D');

INSERT INTO receipt (id, sku, qty) VALUES
    (11, 'A', 3), (12, 'A', 3), (13, 'B', 5);

INSERT INTO shipment (id, sku, qty) VALUES
    (21, 'A', 1), (22, 'A', 2), (23, 'A', 1), (24, 'C', 2);

-- A 的两组明细按商品编号连接后，哪些记录配成了一行？
SELECT r.id AS receipt_id, s.id AS shipment_id,
       r.qty AS received, s.qty AS shipped
FROM item AS i
LEFT JOIN receipt  AS r ON r.sku = i.sku
LEFT JOIN shipment AS s ON s.sku = i.sku
WHERE i.sku = 'A'
ORDER BY r.id, s.id;

-- 对照一：先配对再求和。
SELECT i.sku, COUNT(*) AS joined_rows,
       SUM(r.qty) AS received, SUM(s.qty) AS shipped
FROM item AS i
LEFT JOIN receipt  AS r ON r.sku = i.sku
LEFT JOIN shipment AS s ON s.sku = i.sku
WHERE i.sku = 'A'
GROUP BY i.sku;

-- 对照二：按数量值去重。
SELECT i.sku, SUM(DISTINCT r.qty) AS received,
       SUM(DISTINCT s.qty) AS shipped
FROM item AS i
LEFT JOIN receipt  AS r ON r.sku = i.sku
LEFT JOIN shipment AS s ON s.sku = i.sku
WHERE i.sku = 'A'
GROUP BY i.sku;

-- 按每种商品分别汇总入库和出库。
WITH received_by_sku AS (
    SELECT sku, SUM(qty) AS units
    FROM receipt
    GROUP BY sku
),
shipped_by_sku AS (
    SELECT sku, SUM(qty) AS units
    FROM shipment
    GROUP BY sku
)
SELECT i.sku, COALESCE(r.units, 0) AS received,
       COALESCE(s.units, 0) AS shipped
FROM item AS i
LEFT JOIN received_by_sku AS r ON r.sku = i.sku
LEFT JOIN shipped_by_sku  AS s ON s.sku = i.sku
ORDER BY i.sku;
