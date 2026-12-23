---
title: 用 encodeInto 分块写 UTF-8，下一块从哪里开始？
date: 2026-12-23
domain: JavaScript
tags: [TextEncoder, UTF-8, Uint8Array]
---

把 `A猫😀B` 写进一个 6 字节的缓冲区，第一次调用 `TextEncoder.encodeInto()` 会返回 `{ read: 2, written: 4 }`。缓冲区明明还空着两个字节，为什么先停下了？如果已经把这 4 个字节交给下游，下一次该从字符串的哪个位置继续？

## 两个计数，各管一边

把字符串摊开，可以看到输入下标和输出字节从“猫”开始就对不上了。表中下标从零开始，字节用十六进制表示。

| 文本 | JavaScript 字符串下标 | UTF-8 字节 |
| --- | --- | --- |
| A | 0 | `41` |
| 猫 | 1 | `E7 8C AB` |
| 😀 | 2、3 | `F0 9F 98 80` |
| B | 4 | `42` |

`read` 数输入端已消费的 UTF-16 码元，与字符串的 `length` 和 `slice()` 使用同一种单位。`written` 数输出端已经写入的字节，与 `Uint8Array` 的下标使用同一种单位。写完 `A猫`，输入用掉两个码元，输出用掉四个字节。[MDN 中文文档对返回值的说明](https://developer.mozilla.org/zh-CN/docs/Web/API/TextEncoder/encodeInto#返回值)

接下来轮到 😀。它需要四个字节，剩余两个位置装不下。编码器会在这个码点之前停下，既不写它的前两个字节，也不跳过去写后面的 B。因此，下一次传入 `text.slice(2)`，得到 `😀B`。如果误用 `text.slice(4)`，读到的就只剩下 B，拼接结果会悄悄少一个表情。[WHATWG Encoding Standard 的写入算法](https://encoding.spec.whatwg.org/#dom-textencoder-encodeinto)

## 复用数组时，只取本轮写过的部分

下面的程序复用同一个 6 字节数组，每轮输出一块。为了看清真正交付的内容，它立刻把有效字节转成十六进制。示例在 Linux、Node.js 26.15.0 上运行，保存为 `encode.mjs` 后执行 `node encode.mjs`，无需安装依赖。

```js
const text = "A猫😀B";
const encoder = new TextEncoder();
const buffer = new Uint8Array(6);
let offset = 0;

while (offset < text.length) {
  const { read, written } = encoder.encodeInto(text.slice(offset), buffer);
  const bytes = buffer.subarray(0, written);
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0"));
  console.log(offset, read, written, hex.join(" "));
  offset += read;
}
```

输出的前三列依次是本轮输入起点、消耗的码元数和写入的字节数：

```text
0 2 4 41 e7 8c ab
2 3 5 f0 9f 98 80 42
```

两块合起来正好是表中的九个字节。每次调用都从所给目标视图的起点写起，`written` 之后的位置保持原值。如果整块发送，本例第一轮就会多发两个零；复用数组时，多发的也可能是上一轮留下的字节。这里可以用 `subarray(0, written)`，因为日志在下一轮覆盖前就已读完它。若要把各块存进队列稍后使用，应改用 `buffer.slice(0, written)` 复制有效字节，或等接收方用完视图再复用数组。

## 三个字节的缓冲区会卡在哪里

把示例中的容量改成 3，第一轮只能写 A，第二轮刚好写完“猫”。第三轮面对 😀，此时即使缓冲区全空也放不下它，返回的 `read` 和 `written` 都是 0。输入偏移量于是停在 2，原样重试会一直重复这一轮。

一个 Unicode 标量值的 UTF-8 编码至多占四个字节。像示例这样从完整字符串的剩余部分继续、每轮都提供全新的可写空间时，容量至少为 4 就能保证非空输入每次都有进展。如果调用方提供的是某块内存的末尾视图，只剩一到三个位置，遇到零进展就要换到足够大的空间，并保留原输入偏移量。

这个保证也有一个输入前提：每次传入的字符串本身保留了要编码的码点。若上游先按固定码元数把 😀 的两个代理码元拆开，再分别调用 `encodeInto()`，两次调用都会把孤立的代理码元编码为替换字符 U+FFFD。按返回的 `read` 从原串续写，可以让输出空间决定在哪里停下，同时保住原串中完整的代理对。
