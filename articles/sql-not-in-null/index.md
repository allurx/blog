---
title: 为什么子查询多了一个 NULL，NOT IN 就查不到缺件了？
date: 2026-12-03
domain: 数据库
tags: [SQL, SQLite, "NULL", NOT IN, NOT EXISTS]
---

清单上有三个包裹，编号为 101、102、103。仓库收到了 102，另有一条扫码记录没有读出编号。现在要找的是**尚无同编号签收记录的包裹**。按这个口径，结果应该是 101 和 103。但用 `NOT IN` 写查询，结果却是零行。

## 把筛选条件放进 SELECT 看一眼

下面的 SQL 可以在同一个 SQLite 内存数据库中依次执行，有命令行工具时用 `sqlite3 :memory:` 打开即可。示例使用 SQLite 3.53.1 核对。清单不允许缺少编号，扫码表则保留读码失败的原始记录。

```sql
CREATE TABLE manifest (parcel_id INTEGER NOT NULL);
CREATE TABLE scans (parcel_id INTEGER);
INSERT INTO manifest VALUES (101), (102), (103);
INSERT INTO scans VALUES (102), (NULL);

SELECT parcel_id
FROM manifest
WHERE parcel_id NOT IN (SELECT parcel_id FROM scans);
```

看到空结果时，可以先保留所有清单行，让数据库把判断结果作为一列返回。这里用 SQLite 的 `quote()` 显示结果，使空值明确显示为文本 `NULL`，避免客户端把它显示成空白。

```sql
SELECT parcel_id,
       quote(parcel_id IN (SELECT parcel_id FROM scans)) AS in_result,
       quote(parcel_id NOT IN (SELECT parcel_id FROM scans)) AS not_in_result
FROM manifest
ORDER BY parcel_id;
```

| 包裹编号 | in_result | not_in_result |
| ---: | --- | --- |
| 101 | NULL | NULL |
| 102 | 1 | 0 |
| 103 | NULL | NULL |

对 101 来说，要断言它不在扫码表里，必须能确定它与右侧的**每一个值**都不相等。比较 `101 <> 102` 得到真，比较 `101 <> NULL` 得到未知。把两个条件用 `AND` 连接，结果仍是未知。102 则有一次明确命中，只凭这一条就足以断定“不在表里”为假。可见同一个 `NULL` 对这两行的影响并不一样。

接下来才轮到 `WHERE`。它只保留结果为真的行，假和未知都会被筛掉，所以三行最后都没有出现。删掉那条读码失败的记录，101 和 103 的判断就都变成了真。[SQLite 的 IN 与 NOT IN 真值表](https://www.sqlite.org/lang_expr.html#the_in_and_not_in_operators) · [WHERE 的筛选规则](https://www.sqlite.org/lang_select.html#whereclause)

## 把“没有同编号记录”直接写出来

对清单里的每一行，到扫码表里找一个编号相等的记录。只要找到了，包裹就应从待核对清单里移除。这个条件可以用相关子查询表达，子查询中的 `m.parcel_id` 指向当前正在判断的清单行。

```sql
SELECT m.parcel_id
FROM manifest AS m
WHERE NOT EXISTS (
    SELECT 1
    FROM scans AS s
    WHERE s.parcel_id = m.parcel_id
)
ORDER BY m.parcel_id;
```

这里的 `SELECT 1` 只表示找到一行，常数 1 本身不参与编号比较。对 101 而言，内层筛选留下零行，`NOT EXISTS` 成立。对 102 而言，扫码表里有一行通过内层筛选，`NOT EXISTS` 不成立。那条没有编号的记录无法让等号判断为真，所以最终返回 101 和 103。这个结果表示库里没有同编号的签收证据，仍然允许现场有包裹已经到达、只是条码没读出来。

## 只在右侧过滤 NULL，什么时候也够用？

本例的清单编号有 `NOT NULL` 约束，因此也可以给原查询的子查询加上 `WHERE parcel_id IS NOT NULL`。这样，左右两侧参与比较的编号都已知，逐个排除与查找同编号记录会得到相同的清单。

如果将清单改为接收临时导入数据，左侧编号也可能缺失，这两种写法就有区别。下面只看一条编号为 `NULL` 的清单行，右侧仍先滤掉空值。

| 过滤后的扫码编号 | 左侧 NULL 的 NOT IN 结果 | 按等号匹配的 NOT EXISTS 结果 |
| --- | --- | --- |
| 还有一个编号 102 | 未知，筛掉 | 真，保留 |
| 没有任何行 | 真，保留 | 真，保留 |

第二行最容易漏掉。右侧为空集时，没有任何元素需要比较，SQLite 的 `NOT IN` 对空的左值也返回真。如果业务要求只报告**编号已知**的缺件，应把 `m.parcel_id IS NOT NULL` 明确写在外层，再用 `NOT EXISTS` 查找匹配。这样即使扫码表当天一条记录都没有，清单上的缺失编号也会按同一条规则处理。
