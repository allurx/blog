---
title: 把两个 CSS 选择器合并成 :is()，为什么标签变绿了？
date: 2026-12-20
domain: 前端
tags: [CSS, 选择器, 层叠, 优先级]
---

面板里的状态标签默认是绿色，加上 `muted` 类后显示为灰色。样式表原本用 `.panel .badge, #preview .badge` 同时照顾普通面板和预览区。为了少写一次 `.badge`，把它改成 `:is(.panel, #preview) .badge`，结果灰色标签变绿了。页面里甚至没有 `id="preview"`。

这次改写选中的元素完全相同。发生变化的是两条声明都选中标签时，浏览器拿什么来决定它的颜色。

## 在没有预览区的页面里复现

把下面的内容保存为 `badge.html`，用浏览器打开。示例在 Linux、Chromium 158.0.8127.0 下验证。两条规则都来自同一段作者样式，没有层叠层、内联样式或 `!important`，所以可以直接比较选择器优先级；优先级相同时才由书写顺序决定。

```html
<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<title>状态标签的颜色</title>
<style>
  .panel .badge, #preview .badge {
    color: #176d54;
  }

  .dashboard .muted {
    color: #596579;
  }
</style>
<main class="dashboard">
  <section class="panel">
    <span class="badge muted">已归档</span>
  </section>
</main>
</html>
```

初次打开时，“已归档”是灰色。在开发者工具控制台执行 `getComputedStyle(document.querySelector(".badge")).color`，结果为 `rgb(89, 101, 121)`。现在只把第一条规则的选择器换成 `:is(.panel, #preview) .badge`，保留两条声明的顺序，再刷新。结果变为绿色的 `rgb(23, 109, 84)`。两次都是绿色和灰色规则同时命中，变化发生在命中之后的比较环节。

## 逗号放在括号外和括号内，计分位置不同

把本例用到的优先级记成三元组 `(ID 数, 类数, 类型数)`。一般来说，属性选择器和普通伪类也计入第二项，伪元素计入第三项。从左向右比较，第一处不同就能决定高低。后代组合符（两个选择器中间的空格）不计分，祖先在 DOM 中隔了几层也不影响分数。[Selectors Level 4 的优先级计算规则](https://www.w3.org/TR/selectors-4/#specificity-rules)

**顶层逗号列表按实际匹配的分支比较。** 在原页面里，绿色规则只有 `.panel .badge` 匹配，分数是 `(0,2,0)`。灰色规则 `.dashboard .muted` 也是 `(0,2,0)`，它写得靠后，标签就显示灰色。如果一个顶层列表有多个分支都匹配同一元素，则取这些**已匹配分支**里的最高分。

**`:is()` 取整个参数列表的最高分。** 匹配时，祖先符合 `.panel` 或 `#preview` 中的任意一项就够了。计分时，`:is(.panel, #preview)` 取两者中较高的 `(1,0,0)`；即使这次只有类分支命中，那个 ID 仍然参与计算。再算上括号外的 `.badge`，绿色规则达到 `(1,1,0)`，胜过后面的 `(0,2,0)`。`:is()` 自身不额外加一份普通伪类的分数。[规范对 :is() 的定义与示例](https://www.w3.org/TR/selectors-4/#matches)

可以再做一次对照：给 `section` 同时保留 `class="panel"` 并加上 `id="preview"`。这时连原来的逗号写法也会显示绿色，因为 `#preview .badge` 终于**实际匹配**了。这个改动能帮助区分“ID 出现在样式表里”和“ID 分支在这个元素上匹配”这两件事。

## 用 :where() 只限定生效范围

如果绿色只是组件默认色，而页面作者应该能轻松覆盖它，可以写成 `:where(.panel, #preview) .badge`。它仍然检查标签是否位于面板或预览区里，但 `:where()` 连同参数贡献的优先级为零。括号外的 `.badge` 仍然计分，因此整条规则是 `(0,1,0)`。下表保持同一条灰色规则和相同书写顺序，仅替换绿色规则的选择器。[规范对 :where() 的定义](https://www.w3.org/TR/selectors-4/#zero-matches)

| 绿色规则的选择器 | 只有面板类 | 面板同时有预览区 ID |
| --- | --- | --- |
| `.panel .badge, #preview .badge` | 灰，绿色规则为 `(0,2,0)` | 绿，绿色规则为 `(1,1,0)` |
| `:is(.panel, #preview) .badge` | 绿，绿色规则为 `(1,1,0)` | 绿，绿色规则为 `(1,1,0)` |
| `:where(.panel, #preview) .badge` | 灰，绿色规则为 `(0,1,0)` | 灰，绿色规则为 `(0,1,0)` |

所以，原样式若有意让预览区的绿色更难覆盖，保留顶层逗号列表就能表达这个差别。若面板类和预览区 ID 只用来圈定组件出现的位置，`:where()` 更贴近这个意图。重构时除了检查选择器是否仍命中同一批元素，还值得给其中一个元素加上覆盖类，核对最终计算样式；只数匹配到了几个标签，三种写法的结果都会一样。
