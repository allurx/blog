---
title: Arrow 列表列怎样区分 null、空列表和只含一个 null 的列表？
date: 2026-12-24
domain: 数据分析
tags: [Apache Arrow, PyArrow, 列式存储, 缺失值]
---

一张采样表每行记录一批读数。三批数据分别写成 `null`、`[]`、`[null]`：第一批没有上报列表，第二批上报了零个读数，第三批上报了一个位置，但读数缺失。如果要统计每批的采样位置数，三个答案依次是未知、0 和 1。读 Apache Arrow 的列表列时，只看相邻偏移量之差，会把其中的“未知”算成一个看似合理的整数。

## 先看这一行有没有列表，再看它占了几格

以普通变长列表 `List<Int32>` 为例。Arrow 把各行的整数放在一个子数组里，用偏移量标出每行对应的区间。五行需要六个边界，因为上一行的终点同时是下一行的起点。偏移量以**子数组的元素**为单位。区间左闭右开，`[2, 4)` 指下标 2 和 3。

假设六个偏移量是 `[0, 2, 2, 4, 5, 6]`，子数组是 `[5, 7, 80, 90, null, 11]`。父数组还有一份有效性位图，每一位回答“这一行的列表是否存在”。按下面的位图读，就得到五个不同的行值。

| 行号 | 父有效位 | 子数组区间 | 这一行的列表 | 列表长度 |
| ---: | ---: | --- | --- | ---: |
| 0 | 1 | `[0, 2)` | `[5, 7]` | 2 |
| 1 | 1 | `[2, 2)` | `[]` | 0 |
| 2 | 0 | `[2, 4)` | `null` | 未知 |
| 3 | 1 | `[4, 5)` | `[null]` | 1 |
| 4 | 1 | `[5, 6)` | `[11]` | 1 |

第 2 行最容易读错。它的两个偏移量相差 2，但父有效位为 0，所以这批数据缺失。Arrow 允许缺失列表占用非空区间，区间内可以是任意内容。这里特意放入 80 和 90，即使换成另外两个数，第 2 行的逻辑值也完全相同。反过来，即使两个偏移量相等，也得查看父有效位才能判定它是空列表还是缺失列表。[Apache Arrow 列式格式中的 List 布局](https://arrow.apache.org/docs/format/Columnar.html#list-layout)

第 3 行则要看两层有效性。父有效位为 1，偏移量相差 1，已经足以确定列表长度为 1。再去读子数组的第 4 个下标，才由子数组自己的有效位读出 `null`。因此，这一行有一个采样位置，有效读数却是零个。

## 切片后，直接取 values 会多读哪些数？

在 PyArrow 中可以把这五行原样构造出来。`from_arrays` 的 `mask` 参数用 `True` 标记缺失，所以代码里的 `missing` 与表中的父有效位正好相反。下面先打印所有行及其长度，再用 `slice(2, 3)` 从第 2 行起取三行，比较两种读取其元素的方式。

示例在 Linux x86-64、Python 3.12.16 和 PyArrow 27.0.0 上运行。在虚拟环境执行 `python -m pip install pyarrow==27.0.0`，将代码保存为 `list_rows.py` 后执行 `python list_rows.py` 即可复现。

```python
import pyarrow as pa

samples = pa.array([5, 7, 80, 90, None, 11], type=pa.int32())
offsets = pa.array([0, 2, 2, 4, 5, 6], type=pa.int32())
missing = pa.array([False, False, True, False, False])
batches = pa.ListArray.from_arrays(offsets, samples, mask=missing)

print(batches.to_pylist())
print(batches.value_lengths().to_pylist())
tail = batches.slice(2, 3)
print(tail.values.to_pylist())
print(tail.flatten().to_pylist())
```

```text
[[5, 7], [], None, [None], [11]]
[2, 0, None, 1, 1]
[5, 7, 80, 90, None, 11]
[None, 11]
```

最后两行都来自同一份切片。`tail.values` 取到底层子数组，于是 5 和 7 虽然属于切片外的第 0 行，仍然可见。80 和 90 也出现了，因为底层确实给它们留了位置。仅仅裁掉切片首尾还不够：按偏移量取子数组的 `[2, 6)`，里面依然有属于缺失父行的 80 和 90。

`tail.flatten()` 按切片中的逻辑列表展开一层。第 2 行缺失，没有元素可输出；第 3 行贡献一个空值；第 4 行贡献 11，合起来就是 `[None, 11]`。要逐批统计位置数，用 `value_lengths()` 可以保留缺失批次与零长度批次的区别。要遍历所选批次里的所有采样位置，用 `flatten()`；如果之后只关心有效读数，再过滤展开结果中的空值。[PyArrow 的 ListArray API](https://arrow.apache.org/docs/python/generated/pyarrow.ListArray.html#pyarrow.ListArray.flatten)
