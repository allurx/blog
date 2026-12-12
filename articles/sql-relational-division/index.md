---
title: 怎样用 SQL 找出修完全部必修课的人？
date: 2026-12-12
domain: 数据库
tags: [SQL, SQLite, 关系除法, NOT EXISTS]
---

本期有两门必修课。甲通过了两次 SQL，乙通过了 SQL 和一门选修课，丙通过了两门必修课，还多修了一门。三个人都有至少两条通过记录，但只有丙能结业。

如果必修清单下学期可能变化，查询就不能把课程名写死。可以换一个容易查证的问题：**对这名学员，能不能指出一门他还没通过的必修课？** 找得出一门就淘汰，找不出才保留。这类“找出与清单里每一项都有关联的对象”的查询，通常称为关系除法。

## 先分清三张名单

学员名单决定谁有资格接受检查，必修清单决定要检查什么，通过记录提供证据。三者各自有用。尤其是从未通过任何课的丁，他没有通过记录，但仍属于学员名单。

下面的 SQL 可在同一个 SQLite 内存库中依次运行。示例在 Linux 上用 Python 3.12.16 自带的 `sqlite3` 接口、SQLite 3.53.1 核对；也可以在 SQLite 命令行中用 `sqlite3 :memory:` 打开临时会话。为方便对照，用短名称作标识，实际系统可换成稳定的学员和课程 ID。

```sql
CREATE TABLE student (name TEXT NOT NULL PRIMARY KEY);
CREATE TABLE required (course TEXT NOT NULL PRIMARY KEY);
CREATE TABLE passed (name TEXT NOT NULL, course TEXT NOT NULL);

INSERT INTO student VALUES ('甲'), ('乙'), ('丙'), ('丁');
INSERT INTO required VALUES ('SQL'), ('网络');
INSERT INTO passed VALUES
    ('甲', 'SQL'), ('甲', 'SQL'),
    ('乙', 'SQL'), ('乙', '摄影'),
    ('丙', 'SQL'), ('丙', '网络'), ('丙', '摄影');
```

通过记录允许重复。一条记录表示一次通过，业务只要求每门必修课至少通过一次。额外通过选修课也不会使学员失去资格。用集合来描述，要求的是“必修课程集合包含于该学员通过的课程集合”。

## 把缺的课程查出来

先只看乙。逐门检查必修课，保留那些在乙的通过记录里找不到的课：

```sql
SELECT r.course
FROM required AS r
WHERE NOT EXISTS (
    SELECT 1
    FROM passed AS p
    WHERE p.name = '乙' AND p.course = r.course
);
```

结果只有“网络”。检查 SQL 时，内层能找到乙通过 SQL 的记录，这门课就从缺课清单中排除。检查网络时，丙通过网络的记录帮不了乙，乙通过摄影的记录也帮不上忙。学员和课程两个条件必须在**同一条证据**上同时成立。

现在把固定的乙换成外层正在检查的学员，再用一层 `NOT EXISTS` 保留缺课清单为空的人：

```sql
SELECT s.name
FROM student AS s
WHERE NOT EXISTS (
    SELECT 1
    FROM required AS r
    WHERE NOT EXISTS (
        SELECT 1
        FROM passed AS p
        WHERE p.name = s.name AND p.course = r.course
    )
)
ORDER BY s.name;
```

| 学员 | 由内层条件筛出的缺课清单 | 外层是否保留 |
| --- | --- | --- |
| 甲 | 网络 | 否 |
| 乙 | 网络 | 否 |
| 丙 | 空 | 是 |
| 丁 | SQL、网络 | 否 |

可以由里向外读这条查询：最内层找通过证据，中间层找反例，最外层选没有反例的学员。两个 `SELECT 1` 里的常数都不参与计数。甲的两条 SQL 通过记录可以证明他修过 SQL，却无论如何也填不上“网络”这个缺项。[SQLite 对 EXISTS 和关联子查询的定义](https://sqlite.org/lang_expr.html#the_exists_operator)

## 两门课的数量为什么不够

按人分组再比较数量也能表达覆盖关系，但得先确定数的是什么。`COUNT(*) >= 2` 会把重修 SQL 的甲算进去。改成 `COUNT(DISTINCT course) >= 2` 能排除甲，乙仍会凭一门摄影入选。如果直接要求通过的课程数等于 2，还会把多修了一门的丙排除。

计数法成立的条件是**只数命中必修清单的不同课程**。这些课程已是必修清单的子集，子集与清单大小相同，才能推出两者相等。即使如此，若从通过记录出发做内连接再分组，还要处理那些根本没有产生分组的学员。双层 `NOT EXISTS` 从完整学员名单出发，不需要靠补零把人找回来。

## 清单为空时，谁能结业？

在上面的临时库执行 `DELETE FROM required;`，再运行完整查询，四名学员都会返回，包括丁。此时逐人查找缺课，连一门可作反例的课都没有。这正是“所有必修课都已通过”在空清单上的含义。

业务上，空清单也可能表示教务尚未完成配置，需要暂缓结业。若是这条规则，在最外层的 `WHERE` 中另加 `EXISTS (SELECT 1 FROM required)`，用 `AND` 接上原条件。这样空清单返回零人，恢复两门必修课后仍只返回丙。清单是否已经启用与学员是否缺课，是两个可以分别检验的条件。
