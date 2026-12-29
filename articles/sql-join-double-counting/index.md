---
title: 两次 LEFT JOIN，为什么把 6 件入库算成了 18 件？
date: 2026-12-29
domain: 数据库
tags: [SQL, SQLite, 连接, 聚合]
---

商品 A 有两笔入库，各 3 件，还有三笔出库，分别是 1、2、1 件。收发报表应该列出入库 6 件、出库 4 件。可一条看起来很自然的 SQL 却报出入库 18 件、出库 8 件，而且最终结果里 A 确实只有一行。要找到多出来的数量，得回到 `SUM` 求和之前，看看每笔流水在那时出现了几次。

## 先拿掉 GROUP BY，看流水编号怎样配对

报表涉及三张表。商品表 `item` 每个商品编号（SKU）只有一行。入库表 `receipt` 和出库表 `shipment` 都是一笔流水一行，各有自己的流水编号 `id` 和件数 `qty`。入库与出库分别登记，一笔出库没有指定对应哪笔入库。

下面只取商品 A，方便与原始流水对账。`COUNT(*)` 记录送进这一组的行数。

```sql
SELECT i.sku, COUNT(*) AS joined_rows,
       SUM(r.qty) AS received, SUM(s.qty) AS shipped
FROM item AS i
LEFT JOIN receipt  AS r ON r.sku = i.sku
LEFT JOIN shipment AS s ON s.sku = i.sku
WHERE i.sku = 'A'
GROUP BY i.sku;
```

结果是 `A | 6 | 18 | 8`。把上面的查询改成选取 `r.id` 和 `s.id`，保留相同的 `FROM`、`LEFT JOIN` 和 `WHERE`，去掉分组和聚合。得到的六对流水编号可以排成下表，每个格子对应连接结果中的一行。

| 入库流水 | 出库 21（1 件） | 出库 22（2 件） | 出库 23（1 件） |
| --- | --- | --- | --- |
| 11（3 件） | (11, 21) | (11, 22) | (11, 23) |
| 12（3 件） | (12, 21) | (12, 22) | (12, 23) |

横着读第一行，入库 11 的 3 件随着三笔出库出现了三次。入库 12 也一样，于是入库合计成了 $(3+3)\times3=18$ 件。竖着看，每笔出库都和两笔入库配过对，出库合计就成了 $(1+2+1)\times2=8$ 件。最后的 `GROUP BY` 把六行汇成一个商品，六行各自携带的数量都参与了求和。[SQLite 对连接和分组的定义](https://sqlite.org/lang_select.html)

这里的倍数取决于连接条件。两张明细表都只按商品编号匹配主表时，某个商品有 $m$ 笔入库、$n$ 笔出库，且两边都有流水，它就会产生 $m\times n$ 行。某一边为空时，`LEFT JOIN` 会在那一边补上 `NULL`；两边都空也会保留商品的一行。这解释了为什么只挑“每边恰有一笔”的商品核对，很容易漏掉这个错误。

## DISTINCT 会把两笔相同件数的入库也合并

如果把 `SUM(r.qty)` 改成 `SUM(DISTINCT r.qty)`，A 的入库量会从 18 跌到 3。入库 11 和 12 是两笔真实的业务，各自都应贡献 3 件。但传给 `DISTINCT` 的值是件数，两笔流水的 3 最终只留下一个。出库侧同理，1、2、1 去重只剩 1 和 2，合计也变成了 3。[SQLite 聚合函数的 DISTINCT 规则](https://sqlite.org/lang_aggfunc.html)

如果问题是“有几笔入库”，`COUNT(DISTINCT r.id)` 在本例中能正确给出 2，因为流水编号是主键。要回答“入库多少件”，两笔编号不同的入库都该参加求和，哪怕件数碰巧相同。

## 让两边各自算完，再按商品对齐

报表需要每个商品一行。可以先从入库表单独算出每个商品的总入库量，再从出库表单独算出总出库量。此时每个汇总结果里，一个商品最多只有一行。主表依次连接这两份结果，就不会让另一边的流水数改变已经算好的合计。

```sql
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
```

外层查询直接取两边的合计。样例中的 `qty` 不允许为 `NULL`，所以找不到某边的汇总行，表示该商品在那一边没有流水。这里用 `COALESCE` 把缺失的合计显示为 0。

| 商品 | 入库（件） | 出库（件） |
| --- | ---: | ---: |
| A | 6 | 4 |
| B | 5 | 0 |
| C | 0 | 2 |
| D | 0 | 0 |

[完整 SQL 示例](./stock-totals.sql)包含建表语句、四个商品的数据和三种求和结果。使用 SQLite 3.55.0 命令行实测。下载后在文件所在目录执行以下命令，即可在内存数据库里看到六对流水编号，再对照各次求和。

```sh
sqlite3 -header -column ":memory:" ".read stock-totals.sql"
```

核对实际报表时，可以做一个只改动出库表的试验。给 A 再加一笔 2 件的出库，正确查询的出库量会从 4 变成 6，入库量仍是 6。第一条查询却会把两笔入库各算四遍，报出入库 24 件。如果报表还要按仓库区分，一行就应当代表一个仓库中的一种商品。两张明细表都先按“仓库、商品”汇总，最后也用这两个字段一起连接，各仓库的数量才能对齐。
