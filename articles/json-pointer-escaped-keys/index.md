---
title: JSON 键名里有斜杠，怎样准确指向它？
date: 2026-12-27
domain: Web
tags: [JSON, JSON Pointer, RFC 6901]
---

校验器报告第一个读数有误，位置是 `/sensor~1west/0`。如果把它当成文件路径，很容易去找名为 `sensor` 的对象，再找它的 `west` 属性。实际上，校验器指向的是键名里带斜杠的 `sensor/west`。当这两种结构同时存在时，读错指针甚至也能取到一个看似合理的数。

## 同一份文档里的两个读数

JSON Pointer 用一串从根出发的步骤指向一个值。每个未转义的斜杠引出一步，步内的 `~1` 代表键名里的斜杠，`~0` 代表键名里的波浪号。来看一份刻意保留了几种相似键名的文档。[RFC 6901 的语法与求值规则](https://www.rfc-editor.org/rfc/rfc6901.html#section-3)

```json
{
  "sensor/west": [18],
  "sensor": { "west": [23] },
  "~1": "标签",
  "": "默认值"
}
```

| 指针字符串 | 从根开始经过的步骤 | 结果 |
| --- | --- | --- |
| `/sensor~1west/0` | 键 `sensor/west`，数组下标 0 | 18 |
| `/sensor/west/0` | 键 `sensor`，键 `west`，数组下标 0 | 23 |
| `/~01` | 键 `~1` | `"标签"` |
| `/` | 键名为空字符串 | `"默认值"` |
| 空字符串 | 零步 | 整个根对象 |

前两行解释了为什么要**先分段，再解码每一段**。如果先把整个指针里的 `~1` 还原成斜杠，两条指针就会变成完全相同的文本，之后无从判断哪个斜杠原本属于键名。最后两行则说明，分段时不能顺手丢掉空段：零步和走一步访问空键，指向的是不同的值。

## 为什么 ~01 只能解出两个字符

从原始键名 `~1` 出发，波浪号编码成 `~0`，后面的数字 1 保持原样，连在一起就是 `~01`。解码时可以从左到右读一次：读到 `~0` 就输出一个波浪号，继续读取剩下的 1，结果是字面量 `~1`。刚输出的字符不应再参与本次解码。

若用两次全局替换来实现，就有了顺序要求。编码时先处理波浪号，再处理斜杠；解码时先处理 `~1`，再处理 `~0`。解码顺序一旦颠倒，`~01` 会先变成 `~1`，随后被误解成斜杠。[RFC 6901 第 4 节](https://www.rfc-editor.org/rfc/rfc6901.html#section-4)

下面只实现指针字符串与路径段数组之间的转换，便于直接验证来回转换是否保留了键名。示例在 Linux、Node.js 26.15.0 上运行，保存为 `pointer.mjs` 后执行 `node pointer.mjs` 即可。

```js
function encodePointer(parts) {
  return parts.map(part => "/" + part.replaceAll("~", "~0").replaceAll("/", "~1")).join("");
}

function decodePointer(pointer) {
  if (pointer === "") return [];
  if (!pointer.startsWith("/") || /~(?![01])/.test(pointer)) {
    throw new SyntaxError("无效的 JSON Pointer");
  }
  return pointer.slice(1).split("/").map(part =>
    part.replaceAll("~1", "/").replaceAll("~0", "~")
  );
}

for (const parts of [[], [""], ["sensor/west", "0"], ["~1"]]) {
  const pointer = encodePointer(parts);
  console.log(JSON.stringify(pointer), JSON.stringify(decodePointer(pointer)));
}
```

```text
"" []
"/" [""]
"/sensor~1west/0" ["sensor/west","0"]
"/~01" ["~1"]
```

## 数字要等读到容器时再解释

程序保留了字符串 `"0"`，因为仅凭指针无法知道下一步要访问哪种容器。在示例的 `sensor/west` 数组里，它表示第一个元素；如果把该字段改成对象 `{"0": 18}`，同一段就表示名为 `0` 的键。`"00"` 也能是合法的对象键，但数组下标不允许这种前导零，不能用一次宽松的整数转换让它悄悄指向第一个元素。

据此可以区分两种错误。`/sensor~2west` 含有未定义的转义，只看字符串就能判错。`/sensor~1west/1` 的语法完全合法，直到访问示例中仅含一个元素的数组时才发现越界。校验器若同时报告出错的段和所在容器，读者就能判断该修指针的写法，还是该检查实际文档的结构。
