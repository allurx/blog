---
title: 名额从 4 个增到 5 个，为什么有一组反而少分了一个？
date: 2026-12-16
domain: 算法设计与分析
tags: [最大余数法, 整数分配, 舍入]
---

一台测试设备今晚有 4 个预约时段，每段只能交给一组。A、B、C 三组约定按 5∶3∶1 分配，允许某组本轮分到零段。理想份额分别是 $20/9$、$12/9$、$4/9$ 段。逐组四舍五入，结果是 2、1、0，排班表空了一段。设备若开放 5 段，同样的做法又会排出 3、2、1，凭空多出一段。

问题在最后几段该给谁。**最大余数法**会把所有时段分完，每组所得也都落在理想份额向下或向上取整的两个选择中。但用它重新计算 5 段的排班，C 组会失去原本分到的那一段。两次分配都算得对。

## 先分整数，再比较各组还差多少

4 段时，先给 A 两段、B 一段、C 零段，还剩一段。三组离各自理想份额还差 $2/9$、$3/9$、$4/9$，C 差得最多，因此拿走最后一段。把 5 段的情况也按这个办法算一遍，就能看出变化发生在哪里。

| 总时段 | 各组理想份额（A、B、C） | 先分的整段 | 余数由大到小 | 最终分配 |
| --- | --- | --- | --- | --- |
| 4 | $2+2/9$，$1+3/9$，$0+4/9$ | 2、1、0 | C、B、A | 2、1、1 |
| 5 | $2+7/9$，$1+6/9$，$0+5/9$ | 2、1、0 | A、B、C | 3、2、0 |

第二行里，C 的理想份额其实从 $4/9$ 涨到了 $5/9$。但多开放一个时段，A 的理想份额增加 $5/9$，B 增加 $3/9$，C 只增加 $1/9$。三组的整数部分这次都没变，A 和 B 的余数却双双超过了 C。剩下两段正好都被它们领走。这个反例里没有并列，也没有计算误差。在席位分配问题里，这种总席位增加、某一方所得反而减少的现象称为**阿拉巴马悖论**。[Hamilton/Vinton 分配法](https://www.census.gov/about/history/historical-censuses-and-surveys/census-programs-surveys/decennial-census/methods.html) · [Fairness in Apportionment](https://www2.census.gov/about/history/historical-censuses-surveys/survey-census-history/decennial/fairness-in-apportionment-young.pdf)

## 为什么每组最多只需补一个

设总名额为 $T$，第 $i$ 组的理想份额为 $q_i$，各组份额之和恰好是 $T$。先分掉所有整数部分后，剩余数 $R$ 满足

$$
R=T-\sum_i\lfloor q_i\rfloor=\sum_i(q_i-\lfloor q_i\rfloor).
$$

左边说明 $R$ 是一个整数，右边是若干个小于 1 的非负小数之和。有 $n$ 个组时，$0\le R<n$。只要把余数从大到小排列，给前 $R$ 个组各补一个，总数就刚好。已经整除的组也不会误领补额：若有非零余数，它们的个数一定大于它们的和 $R$。

为什么优先补给余数大的组？假设一组的理想份额比整数部分多 $f$。向下取整时，绝对误差是 $f$；补一个以后，误差变成 $1-f$。这次补额带来的误差变化是 $1-2f$，$f$ 越大，这个值越小。因此，在必须补足 $R$ 个名额、每组只在上下取整之间选择的条件下，优先给余数最大的组，可以使**各组绝对误差之和最小**。这个结论比较的是同一个总额下的分配方案，没有约束总额改变后两份排班表之间的关系。

## 程序里只需要商和余数

设权重之和为 $W$，计算 $T$ 乘以某组权重，再除以 $W$。整数商是先分的名额，余数是尚未分配的份额的分子。所有组的分母都是 $W$，可以直接比较整数余数。下面的 JavaScript 使用 `BigInt` 保留精确乘积；数组按固定组号排列，余数相同就由组号靠前的一方优先。把代码保存为 `allocate.mjs`，在 Linux、Node.js 26.15.0 下执行 `node allocate.mjs` 即可复现两份排班。

```js
function allocate(total, weights) {
    if (typeof total !== "bigint" || total < 0n ||
        !weights.every(w => typeof w === "bigint" && w >= 0n)) {
        throw new RangeError("名额和权重必须是非负 BigInt 整数");
    }
    const sum = weights.reduce((a, b) => a + b, 0n);
    if (sum === 0n) throw new RangeError("权重之和必须大于零");

    const shares = [];
    const ranked = [];
    let left = total;
    for (const [group, weight] of weights.entries()) {
        const numerator = total * weight;
        const whole = numerator / sum;
        shares.push(whole);
        ranked.push({ group, remainder: numerator % sum });
        left -= whole;
    }

    ranked.sort((a, b) => {
        if (a.remainder === b.remainder) return a.group - b.group;
        return a.remainder > b.remainder ? -1 : 1;
    });
    for (let i = 0; i < Number(left); i++) {
        shares[ranked[i].group] += 1n;
    }
    return shares;
}

for (const total of [4n, 5n]) {
    console.log(allocate(total, [5n, 3n, 1n]).join(", "));
}
```

程序依次输出 `2, 1, 1` 和 `3, 2, 0`。这里转成 `Number` 的只有剩余名额 `left`，它严格小于数组长度。大整数权重、乘积和分得的名额都没有经过浮点数。若两个组权重相同且只剩一个名额，固定组号可以让重算得到相同的表；若每期都用同样的组号打破平局，先后顺序也会每期偏向同一组。

回到设备排班。如果两份表都是预约开放前的备选方案，可以分别按 4 段和 5 段计算。如果 4 段已经确认给各组，第 5 段是临时加开的，那么原有预约就构成了新的约束。此时应保留已确认的 2、1、1，只对新增的一段作决定。整表重算会撤掉 C 已经拿到的时段，即便重算出的每一行都符合同一套比例规则。
