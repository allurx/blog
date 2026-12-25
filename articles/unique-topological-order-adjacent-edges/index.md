---
title: 给定一个拓扑序，怎样判断它是不是唯一解？
date: 2026-12-26
domain: 图算法
tags: [拓扑排序, 有向无环图, 依赖关系]
---

一个构建工具每次都按 `A B C D E` 输出任务。只看运行记录，很难判断到底是依赖关系要求 B 先于 C，还是工具碰巧按名称挑选就绪任务。手里如果已经有一份合法的拓扑序，只需检查其中四对相邻任务，就能回答这个问题，还能在顺序不唯一时直接给出反例。

## 交换两个邻居，哪些约束会变？

设每个任务恰好出现一次，边 `U → V` 表示 U 必须先于 V。五个任务的全部依赖为 `A → B`、`A → C`、`B → D`、`C → E`、`D → E`。在 `A B C D E` 里，每条边都从左指向右，所以这是一份完整、合法的拓扑序。

试着交换 B 和 C，得到 `A C B D E`。A 依然在两者之前，D 和 E 依然在两者之后。交换两个**相邻**任务，只会改变这两个任务彼此的顺序。原图里没有 `B → C`，反向的 `C → B` 又与已知合法序矛盾，所以新序列仍满足全部依赖。这比反复运行排序器更容易验证：即使排序器总按同一种规则打破平局，第二份合法序列依然存在。[NetworkX 对字典序拓扑排序的说明](https://networkx.org/documentation/stable/reference/algorithms/generated/networkx.algorithms.dag.lexicographical_topological_sort.html)

| 原序列中的邻居 | 有无直接边 | 只交换这一对的结果 |
| --- | --- | --- |
| A、B | 有 `A → B` | 违反依赖 |
| B、C | 无 | `A C B D E` 合法 |
| C、D | 无 | `A B D C E` 合法 |
| D、E | 有 `D → E` | 违反依赖 |

这里连可达性搜索都省得做。如果 B 经过另一个节点 X 才能到达 C，那么任何合法拓扑序都要把 X 放在 B 和 C 之间。两者在给定序列里已经相邻，这样的中间节点没有位置可放。对于不相邻的任务，就不能照搬这条推理：A 和 D 之间虽然没有直接边，路径 `A → B → D` 却已经固定了它们的先后。

## 为什么查完所有相邻对就够了

只要找到一对缺少直接边的邻居，交换它们就是另一份合法序。反过来，如果每对邻居都有直接边，把这些边连起来就是一条按给定顺序经过所有任务的链。链上任何两个任务的先后都已确定，因此完整拓扑序只有这一份。这个判据要求输入已经是合法拓扑序；若一条原有边指向序列前方，应先报告顺序无效。[拓扑序与循环依赖的判定](/topological-sort-blocked-nodes/)

这也回答了一个更具体的设计问题：如果规格明确要求图本身只允许 `A B C D E`，最少要补几条边？答案是两条，分别为 `B → C` 和 `C → D`。缺其中任何一条，对应的相邻交换就仍然成立，其他跨得更远的边无法代替它。两条都补上后，相邻边已连成完整的链，无需再加 `A → E` 等传递性约束。

## 一次扫描找出缺少的边

下面约定 `order` 列出了图中全部节点，`edges` 是全部直接依赖。先记录每个节点在序列中的位置，再扫描每条边。终点恰好在起点后一位时，就标记这对邻居已被约束。示例在 Linux、Node.js 26.15.0 上运行，保存为 `order.mjs` 后执行 `node order.mjs` 即可。

```js
function missingLinks(order, edges) {
  const position = new Map(order.map((node, i) => [node, i]));
  if (position.size !== order.length) throw new Error("序列中有重复节点");

  const linked = new Set();
  for (const [from, to] of edges) {
    const i = position.get(from);
    const j = position.get(to);
    if (i === undefined || j === undefined || i >= j) {
      throw new Error("序列不满足依赖：" + from + " → " + to);
    }
    if (j === i + 1) linked.add(i);
  }

  const missing = [];
  for (let i = 0; i + 1 < order.length; i++) {
    if (!linked.has(i)) missing.push([order[i], order[i + 1]]);
  }
  return missing;
}

const order = ["A", "B", "C", "D", "E"];
const edges = [["A", "B"], ["A", "C"], ["B", "D"], ["C", "E"], ["D", "E"]];
const missing = missingLinks(order, edges);
console.log(JSON.stringify(missing));
console.log(JSON.stringify(missingLinks(order, [...edges, ...missing])));
```

第一行输出 `[["B","C"],["C","D"]]`，第二行输出 `[]`。按哈希表查找的平均常数时间计算，检查 $V$ 个节点和 $E$ 条边需要 $O(V+E)$ 时间，额外空间为 $O(V)$。若系统另有任务清单，调用前还要核对节点集合，否则漏掉一个没有任何边的孤立任务，单凭边表发现不了。

实际构建中，补边会让原本可并行的任务互相等待。如果只要求日志每次以相同顺序展示，保留真实依赖，在展示端对就绪任务使用稳定的决胜规则就够了。只有业务确实要求先后时，缺少的那条边才应该写回依赖图。
