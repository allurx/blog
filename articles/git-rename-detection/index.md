---
title: Git 如何认出一个改了名的文件？
date: 2026-12-18
domain: Git
tags: [Git, 重命名检测, 差异比较]
---

一次提交把 `hosts.txt` 改名为 `workers.txt`，顺手追加了一台机器。审查时，如果 Git 把它显示成“删除一个文件，新增一个文件”，读者就得对照两份清单找出新增的机器。如果 Git 把它显示成“重命名，另加一行”，要审的改动就很清楚了。**同一对提交可以产生这两种差异报告。**

要分清哪部分是已经保存的事实，哪部分由比较命令决定，可以做个小实验：用操作系统的 `mv` 改名，完成提交，然后只改 `git diff` 的一个参数。

## 一对提交，三份差异报告

以下命令在 Linux、Bash 和 Git 2.56.1 下运行。先建一个临时仓库。第一版清单有四行，第二版保留这四行，换了文件名，末尾增加一行。两次提交都在临时仓库内，后续命令在同一 shell 中继续运行。

```sh
demo=$(mktemp -d)
cd "$demo"
git init -q
git config user.name allurx
git config user.email allurx@example.invalid

printf '%s\n' node-01 node-02 node-03 node-04 > hosts.txt
git add hosts.txt
git commit -qm 'Record four hosts'

mv hosts.txt workers.txt
printf '%s\n' node-05 >> workers.txt
git add -A
git commit -qm 'Rename worker list and add node-05'
```

现在用 `HEAD^` 指定上一个提交，用 `HEAD` 指定当前提交。`--name-status` 只显示状态和路径，便于观察 Git 是否把两条路径配成一对。

```sh
git diff --name-status --no-renames HEAD^ HEAD
git diff --name-status -M50% HEAD^ HEAD
git diff --name-status -M90% HEAD^ HEAD
```

| 检测选项 | 实际报告 | 怎样读 |
| --- | --- | --- |
| `--no-renames` | `D hosts.txt` 和 `A workers.txt` | 旧路径消失，新路径出现 |
| `-M50%` | `R080 hosts.txt workers.txt` | 两条路径被配成一对，相似度为 80% |
| `-M90%` | `D hosts.txt` 和 `A workers.txt` | 同一对文件未达到 90% 的门槛 |

`R080` 里的 80 是这对文件的相似度分数，50% 和 90% 是命令指定的接受门槛。例子中五行等长，新文件保留了旧文件全部四行，因此 80% 很容易理解。不要把这个特例当成任意文件的计分公式，更不要把 80% 理解为“有八成把握是作者改的名”。要审那一行具体改了什么，去掉 `--name-status`，执行 `git diff -M50% HEAD^ HEAD`，补丁中就能看到 `+node-05`。[Git 的重命名检测选项](https://git-scm.com/docs/git-diff)

## 快照记录了什么，比较又补上了什么

可以把观察点再往前移一步。下面两条命令直接列出两次提交根目录里的条目，每行都包含文件模式、对象类型、对象 ID 和名字。

```sh
git ls-tree HEAD^
git ls-tree HEAD
```

第一棵树里有 `hosts.txt`，第二棵里有 `workers.txt`，它们各自指向保存文件内容的 blob 对象。追加一行改变了内容，所以这次两个 blob 的 ID 不同。即使只改名、内容逐字节相同，复用的 blob 也只说明两处内容相同。好几个路径本来就可以指向同一个 blob，它无法充当文件独有的终身编号。

给定这两个快照，Git 先能确定哪些路径消失、哪些路径出现。启用重命名检测时，它再检查候选项的内容，将匹配的删除项和新增项合成一个 `R` 项。这也解释了为什么实验用普通 `mv` 就能得到 `R080`。换成 `git mv` 可以顺便暂存改名，但提交对象里同样没有一条从旧路径指向新路径的改名指令。若随后又编辑了新文件，仍要把编辑后的内容加入暂存区。[Pro Git 对移动文件的说明](https://git-scm.com/book/en/v2/Git-Basics-Recording-Changes-to-the-Repository#_git_mv) · [Git 的差异配对过程](https://git-scm.com/docs/gitdiffcore)

## 沿着新名字找回旧历史

只给一个路径时，普通历史查询从这个路径筛选提交。为了排除个人配置自动跟随改名的影响，第一条命令显式关闭 `log.follow`；第二条从同一个新名字出发，允许 Git 跨过识别到的改名继续找。

```sh
git -c log.follow=false log --format=%s -- workers.txt
git log --follow -M50% --format=%s -- workers.txt
```

第一条只列出 `Rename worker list and add node-05`。第二条还列出 `Record four hosts`。早先那次提交一直在父提交链上；允许跟随改名后，Git 在这一步把要查的路径从 `workers.txt` 换回了 `hosts.txt`。`--follow` 只用于单个文件。如果历史在一次重写附近停住，可以回到那次提交与其父提交之间，不加路径过滤，先看有哪些删除和新增，再用不同门槛核对候选文件的实际改动。[Git 对 --follow 的说明](https://git-scm.com/docs/git-log)

降低门槛能让保留内容较少的文件也成为候选，但旧版若有两份相同的模板，仅凭内容就无法断定作者移动的是哪一份。评审一次既搬目录又大改正文的变更时，把纯移动和实质编辑分成两个提交，可以让前一对快照按完全相同的内容配对，后一对快照在同一路径上展示编辑。即使比较工具换了，读者仍能分别回答“文件去了哪里”和“里面改了什么”。
