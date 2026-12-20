/*
 * Copyright 2026 allurx
 * SPDX-License-Identifier: Apache-2.0
 */

import { renderToString } from "katex";
import type { MarkedExtension } from "marked";

// 紧邻分隔符的内容不能是空白，结束符后不能接数字，以免把两笔美元金额识别为公式。
// 反引号标记行内代码的边界，避免把代码里的 $ 与前文的金额配成公式。
const inlineMath = /(?<![\\$])\$(?![\s$])((?:\\[^\n]|[^\\$`\n])+?)(?<!\s)\$(?![\d$])/;

function renderMath(text: string, displayMode: boolean): string {
    return renderToString(text, { displayMode, output: "mathml", throwOnError: true, trust: false });
}

/**
 * 摘要与正文共用公式分词规则，只有生成 HTML 时才调用 KaTeX。
 */
export const mathExtension: MarkedExtension = {
    hooks: {
        emStrongMask(source) {
            // TeX 的下标与乘号不能提前参与 Markdown 的斜体、粗体配对。
            return source.replace(new RegExp(inlineMath.source, "g"), (match) => `[${"a".repeat(match.length - 2)}]`);
        },
    },
    extensions: [
        {
            name: "inlineMath",
            level: "inline",
            start(source) {
                return source.indexOf("$");
            },
            tokenizer(source, tokens) {
                if (this.lexer.state.inRawBlock || tokens.at(-1)?.raw.endsWith("$")) return undefined;
                const match = inlineMath.exec(source);
                if (match?.index !== 0) return undefined;
                return { type: "inlineMath", raw: match[0], text: match[1] ?? "" };
            },
            renderer(token) {
                return renderMath(String(token["text"]), false);
            },
        },
        {
            name: "displayMath",
            level: "block",
            start(source) {
                return /^\$\$[ \t]*$/m.exec(source)?.index;
            },
            tokenizer(source) {
                const match = /^\$\$[ \t]*\n([\s\S]*?)\n\$\$[ \t]*(?:\n|$)/.exec(source);
                if (!match) return undefined;
                return { type: "displayMath", raw: match[0], text: match[1] ?? "" };
            },
            renderer(token) {
                const math = renderMath(String(token["text"]), true);
                return `<div class="math-block">${math}</div>\n`;
            },
        },
    ],
};
