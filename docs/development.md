# 开发指南

本指南面向修改网站实现的维护者，说明构建边界、源码入口和验证方法。文章内容遵循[写作指南](writing.md)，本地启动见 [README](../README.md#本地运行)，以下命令均在仓库根目录执行。

## 工具与检查基线

类型检查通过 npm 别名直接调用 TypeScript 7 编译器。ESLint 的类型分析仍依赖 TypeScript 6 的 JavaScript API，升级时分别核对编译器和 typescript-eslint 的支持范围。

使用 [.node-version](../.node-version) 指定的 Node.js 完整版本及 `npm ci` 安装锁定依赖。[JS Config](https://github.com/allurx/allurx-build/tree/main/js-config) 提供 Prettier、ESLint、TypeScript、Vite 配置；[package.json](../package.json) 直接声明配置包、开发工具和内容处理依赖的精确版本。文件检查范围由 [ESLint 配置](../eslint.config.ts) 和 [TypeScript 配置](../tsconfig.json) 维护，文章构建与站点专有设置仍留在本工程。

`npm run format` 修改工程文件格式；文章及附件、依赖、构建输出和本地工作目录由 [.prettierignore](../.prettierignore) 排除。工程文本统一使用 LF，`articles/` 保留原始字节。迭代时可分别运行 `format:check`、`lint`、`type-check`，`npm run check` 按该顺序完成静态检查。

浏览器代码和 Node.js 构建脚本分别继承共享类型与 lint 配置，检查运行环境 API 的误用。共享规则与接入方法见 [JS Config 配置说明](https://github.com/allurx/allurx-build/blob/main/js-config/README.md)。[Renovate 配置](../.github/renovate.json)继承 allurx-build 的版本化策略，向 `main` 提交配置包、项目依赖和 Actions 的更新 PR；安装启用、自动合并条件及失败处理见[共享依赖更新指南](https://github.com/allurx/allurx-build/blob/main/docs/dependency-updates.md)。配置包使用 npm 精确版本和锁文件，共享工作流使用完整 commit SHA，升级时分别核对兼容性并验证。

支持桌面与移动端主流常青浏览器的当前及前一个稳定大版本。JavaScript 构建使用共享配置的 `baseline-widely-available`，对应范围由锁定的 Vite 版本确定；这不等同于 Web API 支持保证，剪贴板、弹出层等增强仍须检测实际能力。验证保留无 JavaScript 阅读、打印及下文列出的完整操作链。

## 构建过程与源码入口

构建读取文章及其附件，将 Markdown 渲染为完整页面，校验本地链接后写入 `dist/`。开发服务器共用内容读取、渲染和校验逻辑，在内存中提供页面；Vite 处理浏览器资源。`dist/` 是生成物，会被构建覆盖，不直接编辑或提交。

| 修改内容                       | 维护位置                                                                                                                                                          |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 文章元数据与正文契约           | [scripts/content/article.ts](../scripts/content/article.ts)                                                                                                       |
| 文章包读取、附件与排序         | [scripts/content/read.ts](../scripts/content/read.ts)                                                                                                             |
| 领域分组与细分名称             | [scripts/content/domains.ts](../scripts/content/domains.ts)；列表模板按实际文章计数，未列入分组的领域仍可筛选                                                     |
| Markdown 文本与摘要            | [scripts/markdown/text.ts](../scripts/markdown/text.ts)                                                                                                           |
| Markdown、目录、公式与代码高亮 | [scripts/markdown/render.ts](../scripts/markdown/render.ts)、[math.ts](../scripts/markdown/math.ts)、[highlight.ts](../scripts/markdown/highlight.ts)             |
| HTML 转义与原始标签处理        | [scripts/markdown/html.ts](../scripts/markdown/html.ts)                                                                                                           |
| 页面装配、RSS 与 sitemap       | [scripts/pages.ts](../scripts/pages.ts)                                                                                                                           |
| 页面壳、文章与列表模板         | [scripts/templates/](../scripts/templates/)；`shell.ts` 生成元信息和 JSON-LD，品牌、作者和站点地址来自 [site.config.ts](../site.config.ts)                        |
| 内容与资源清单、本地链接校验   | [scripts/site.ts](../scripts/site.ts)、[scripts/links.ts](../scripts/links.ts)                                                                                    |
| 生产输出、开发服务器接入       | [scripts/build.ts](../scripts/build.ts)、[scripts/dev-plugin.ts](../scripts/dev-plugin.ts)                                                                        |
| 浏览器增强                     | [src/main.ts](../src/main.ts) 初始化主题、代码复制、目录和页面工具；[src/article-search.ts](../src/article-search.ts) 在首页内联执行，首次绘制前恢复筛选状态      |
| 页面壳、列表与文章布局         | [src/styles.css](../src/styles.css) 汇集 [src/styles/](../src/styles/) 中的颜色尺寸、公共背景、控件及页面样式                                                     |
| 正文排版、代码与表格           | [src/styles/prose.css](../src/styles/prose.css)                                                                                                                   |
| 文章目录与当前章节状态         | [src/styles/toc.css](../src/styles/toc.css)、[src/article-toc.ts](../src/article-toc.ts)                                                                          |
| 共享竖向工具栏与原生折叠       | [scripts/templates/tools.ts](../scripts/templates/tools.ts)、[src/page-tools.ts](../src/page-tools.ts)、[src/styles/page-tools.css](../src/styles/page-tools.css) |
| 首屏画布与主题颜色             | [src/styles/initial-theme.css](../src/styles/initial-theme.css) 在页面头部内联，避免外部样式加载前出现错误的背景颜色                                              |
| Vite 配置和插件接入            | [vite.config.ts](../vite.config.ts)                                                                                                                               |

`public/` 保存全站资源。图标以 `public/favicon.svg` 为维护源，`favicon.ico` 和 `apple-touch-icon.png` 是由它导出的兼容文件；修改图标时同步导出这两个文件。响应头在 `public/_headers` 中维护。

首页筛选脚本与首屏主题样式由 [scripts/initial-assets.ts](../scripts/initial-assets.ts) 统一读取，开发和生产共用。筛选脚本保持自包含，在整页静态结构解析完成后同步执行；带筛选参数的页面在状态恢复前暂缓显示，避免刷新时先显示总数或完整列表再切换结果。无 JavaScript 时保留静态文章列表。

代码高亮由构建时的 highlight.js 生成，浏览器仅加载对应主题样式。支持语言在 [scripts/markdown/highlight.ts](../scripts/markdown/highlight.ts) 中显式注册；无语言标记或不支持的语言保留为转义后的纯文本，不自动猜测。高亮支持范围不限制文章选题或示例语言。

## 阅读界面

正文、目录和文章链接在构建时写入 HTML，浏览器脚本只增强操作体验。文章保持自然文档滚动和原生锚点，不以脚本接管正文路由、章节内容或阅读进度。桌面与窄屏共用一份正文和目录语义，代码和表格在各自区域内处理溢出。

页头和主体内容共用一个面板，导航分隔线与正文左右对齐，窄屏使用全部可用宽度。页面工具在文档流之外悬浮，纵向分组排列，可展开和折叠。只有面板外侧空间足够时默认展开，其余宽度默认折叠，选章后也收起工具，避免持续遮挡正文。正文不为工具预留额外内边距。列表提供归档入口，归档提供列表入口，详情另提供目录。各页都能前往顶部和底部。目录使用原生弹出层，每次打开定位当前章节，展开期间的正文滚动只更新章节标记，不强制移动目录列表。工具与目录开合都不改变正文宽度或阅读位置。

目录从 Markdown 解析出的标题生成，保留原有顺序和级别，不限制正文标题的起始级别，也不要求连续使用各级标题。标题跳级时依附最近的较浅标题，没有父标题时作为顶层入口；正文没有标题时不显示目录。文章组织由内容决定，解析器不通过校验或过滤来规定写作结构。

这些交互参考 Aura Reader 的竖向工具栏、侧边目录和独立滚动区域。博客仍以独立网页阅读为基础，不引入书库、分页或阅读器业务状态。没有 JavaScript 时，正文、链接与原生目录开关仍然可用。

代码复制仅使用 Clipboard API，在安全上下文且浏览器支持时显示复制按钮。正式 HTTPS 站点和本机 `localhost` 可使用该功能；局域网 HTTP 预览保留原生选择和手动复制。开合和操作反馈遵循减少动态效果偏好。

正文、文章标题、元数据、代码、表格和输入框保留原生文字选择；导航与操作控件避免拖动误选。弹层动效由自身的层级容器承担，验证时检查进入和退出的中间帧，避免动画祖先临时改变堆叠顺序，或用裁切容器截断圆角阴影。

## 验证与预览

执行项目验证，再启动生产产物的本地预览：

```sh
npm run verify
npm run preview
```

`verify` 依次执行静态检查、[内容契约测试](../scripts/content.test.ts)和静态站点构建。可用 `npm test` 单独运行测试。构建校验文章目录、元数据、本地链接、锚点及资源路径。GitHub Actions 使用相同命令和 [.node-version](../.node-version) 指定的 Node.js，部署阶段直接使用本次验证产物。完整命令以 [package.json](../package.json) 为准。

`preview` 使用 Workers 本地环境，在 `http://127.0.0.1:4173` 提供 `dist/` 中的页面。并行预览其他工程时，可用 `npm run preview "--" --port 4175` 覆盖端口。按本次修改检查页面内容、静态路由、响应头以及资源是否正常加载。

构建通过不能代替浏览器验证。根据受影响的功能，检查以下完整操作链：

- 文章在桌面和窄屏下均可阅读，连续调整宽度并往返跨越布局切换点，检查正文、目录、工具及局部溢出。
- 从文章中部打开目录，定位并跳转章节，重新打开后检查当前章节与焦点；覆盖关闭、取消和返回正文的过程，并验证顶部、底部和列表入口。
- 搜索、主题切换或代码复制发生变化时，覆盖输入、操作结果、再次使用及页面返回，检查应保留和应重置的状态。
- 检查键盘操作、无 JavaScript 阅读与原生目录跳转、打印页面；检查控制台错误和警告、未处理异常、资源加载失败及 DevTools Issues。

验证以最终产物和实际可观察结果为准。不能运行的场景明确报告原因与影响，不将类型检查或构建通过表述为浏览器验证完成。发布核验见[发布指南](deployment.md)。
