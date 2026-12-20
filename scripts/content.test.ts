/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkLocalLinks } from "./links.ts";
import { renderMarkdown } from "./markdown/render.ts";
import { summarizeMarkdown } from "./markdown/text.ts";

await test("正文和摘要区分行内公式、金额、代码和转义的美元符号", () => {
    const paragraph = "斜率 $3/7$，金额 $20、$30，代码 `$x$`，原文 \\$y\\$。";
    const { html } = renderMarkdown(paragraph);

    assert.equal(summarizeMarkdown(paragraph), "斜率 3/7，金额 $20、$30，代码 $x$，原文 $y$。");
    assert.equal(html.match(/<math\b/g)?.length, 1);
    assert.ok(html.includes("金额 $20、$30，代码 <code>$x$</code>，原文 $y$。"));
});

await test("摘要跳过块级公式，章节标题保留行内公式的文本", () => {
    const markdown = "$$\nx=y\n$$\n\n## 时间复杂度 $O(n)$\n\n需要 $n$ 步。";
    assert.equal(summarizeMarkdown(markdown), "需要 n 步。");
    assert.equal(renderMarkdown(markdown).toc[0]?.title, "时间复杂度 O(n)");
});

await test("同名标题自动区分锚点，显式 id 冲突时报告页面和冲突值", () => {
    const page = "demo/index.html";
    const check = (markdown: string) => {
        const { html } = renderMarkdown(markdown);
        checkLocalLinks(new Map([[page, html]]), [], "https://example.com");
    };

    check('## Hello\n\n## Hello\n\n[第二节](#hello-2)\n\n<a name="old" id="old"></a>');
    assert.throws(() => {
        check('<a id="hello"></a>\n\n## Hello');
    }, /demo\/index\.html.*id 重复.*hello/);
});
