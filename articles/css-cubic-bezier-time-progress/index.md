---
title: CSS 缓动曲线怎么读？从 500 毫秒时的位移算起
date: 2026-12-21
domain: 前端
tags: [CSS, Web Animations, Bézier]
---

让一个元素在 1 秒内向右平移 100 像素。使用 `linear` 时，500 毫秒对应 50 像素。把缓动函数换成 `cubic-bezier(1, 0, 1, 1)`，同一时刻只移动了约 11 像素。这个数字可以从四个控制点算出来，也可以把浏览器里的动画停在那一刻直接读数。

## 先找时刻，再读位移

缓动曲线的横轴表示输入进度。在这段正向播放、没有延迟的单段动画中，它等于已经过的时间除以总时长。纵轴表示输出进度。这里只有两个关键帧，横向平移从 0 到 100 像素，因此纵坐标乘以 100 就是位移的像素数。读动画中点时，从横轴的 0.5 向上找到曲线，再水平读出纵坐标。[W3C 的三次贝塞尔缓动函数定义](https://www.w3.org/TR/css-easing-1/#cubic-bezier-easing-functions)

`cubic-bezier(x1, y1, x2, y2)` 给出两个中间控制点，起点固定为 $(0,0)$，终点固定为 $(1,1)$。中间控制点牵引曲线，曲线通常不会经过它们。写下曲线方程时，还要引入参数 $t$。让 $t$ 从 0 走到 1，可以依次描出曲线上的点；每个点都有自己的横坐标 $x(t)$ 和纵坐标 $y(t)$。代入 $t=0.5$ 得到的点，究竟代表哪一刻，取决于它的横坐标。

## 为什么走到一半需要 875 毫秒

例子中的四个点依次为 $(0,0)$、$(1,0)$、$(1,1)$、$(1,1)$。三次贝塞尔曲线给这四个点分配的权重依次是 $(1-t)^3$、$3(1-t)^2t$、$3(1-t)t^2$ 和 $t^3$，总和为 1。只有第一个点的横坐标为 0，所以横坐标等于 1 减去第一项权重。只有最后两个点的纵坐标为 1，所以纵坐标等于最后两项权重之和：

$$
x(t)=1-(1-t)^3,\qquad y(t)=3t^2-2t^3.
$$

先代入好算的 $t=0.5$，得到点 $(0.875,0.5)$。它的意思是，时间过去八分之七时，元素恰好走完一半路程。要回答开头的 **500 毫秒**，需要倒过来解 $x(t)=0.5$。解得 $t=1-\sqrt[3]{0.5}\approx 0.2063$，再代入 $y(t)$ 得到约 0.1101，也就是 11.01 像素。

这个读法还解释了怎样调控制柄。保持两个控制点的纵坐标 0 和 1，把横坐标改为 $1/3$ 和 $2/3$，用同一组权重展开就会得到 $x(t)=t$。此时 $y(t)$ 的公式原封不动，但 500 毫秒已对应 $t=0.5$，所以元素能走到 50 像素。水平拖动控制柄也会改变某一时刻的位移。

## 在浏览器里停在指定时刻

在空白页面的开发者控制台运行下面这段 JavaScript。它用 Web Animations 创建同一段平移，暂停后依次设置动画的 `currentTime`，从计算样式的变换矩阵中读取水平位移 `m41`。这样能直接采样 875 毫秒，即使屏幕刷新时恰好没有画出那一帧。[Animation.currentTime](https://developer.mozilla.org/en-US/docs/Web/API/Animation/currentTime)

```js
{
  const box = document.body.appendChild(document.createElement("div"));
  const animation = box.animate(
    [{ transform: "translateX(0px)" }, { transform: "translateX(100px)" }],
    { duration: 1000, easing: "cubic-bezier(1, 0, 1, 1)", fill: "both" }
  );
  animation.pause();
  for (const ms of [0, 500, 875, 1000]) {
    animation.currentTime = ms;
    const matrix = new DOMMatrixReadOnly(getComputedStyle(box).transform);
    console.log(ms, matrix.m41.toFixed(2));
  }
  animation.cancel();
  box.remove();
}
```

在 Linux 上的 Chromium 158.0.8127.0 中，四行输出依次为：

```text
0 0.00
500 11.01
875 50.00
1000 100.00
```

这里能直接用像素反推缓动进度，是因为两个关键帧之间只改变一个平移量。换成含多个关键帧的动画时，要先确定缓动函数作用于整段动画还是某个关键帧区间，再按相应区间解释横纵坐标。即便横轴仍是时间进度，纵轴也要结合正在插值的属性才能换算成屏幕上的距离。
