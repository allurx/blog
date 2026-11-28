---
title: git diff HEAD 没有输出，为什么还能提交改动？
date: 2026-11-29
domain: Git
tags: [Git, 暂存区, git diff, git commit]
---

把配置里的重试次数从 2 改成 5，执行 `git add`，随后又在编辑器里改回 2。`git diff HEAD` 没有输出，屏幕上的文件也确实写着 2。此时直接执行 `git commit -m "调整重试次数"`，提交里会是几？

答案是 **5**。最容易忽略的细节是第二次保存的位置：编辑器改了工作区里的文件，上一次 `git add` 留在暂存区里的那份内容仍然有效。

## 把三个位置的值并排读出来

下面的命令在一个新的临时仓库中复现这个状态，无需远端。示例环境为 Linux x86-64、Git 2.56.1 和 Bash 5.2.37。按顺序在同一个 Bash 会话执行，仓库内的身份配置只供这次实验使用。

```sh
demo=$(mktemp -d) && cd "$demo" || exit 1
git init -q -b main
git config user.name allurx
git config user.email allurx@example.invalid

echo 'retries=2' > settings.txt
git add -- settings.txt
git commit -qm '初始设置'

echo 'retries=5' > settings.txt
git add -- settings.txt
echo 'retries=2' > settings.txt
```

现在先别提交。分别从最近的提交、暂存区和磁盘读取同一个文件：

```sh
git show HEAD:settings.txt
git show :settings.txt
cat settings.txt
```

第一行读出 `retries=2`，第二行是 `retries=5`，第三行又是 `retries=2`。`HEAD:settings.txt` 指定了提交和路径，`:settings.txt` 则直接读取暂存区中该路径的内容。对这个已跟踪、无合并冲突的文件，把暂存区理解成“下次普通提交准备记录的版本”，就能解释为什么后两行不同。暂存一个文件后，可以继续编辑它；后续编辑要等下次暂存才会进入这个版本。

## 三种 diff 分别比较哪两端

同一个文件对应三处内容，`diff` 只回答给定两端有何差别。以下命令都可以在刚才的临时仓库中运行：

| 命令 | 比较方向 | 这次能看到什么 |
| --- | --- | --- |
| `git diff --cached -- settings.txt` | HEAD → 暂存区 | 删除 `retries=2`，加入 `retries=5` |
| `git diff -- settings.txt` | 暂存区 → 工作区 | 删除 `retries=5`，加入 `retries=2` |
| `git diff HEAD -- settings.txt` | HEAD → 工作区 | 两端都是 `retries=2`，无输出 |

第三行直接比较两个端点，中间的 5 对结果没有影响。因此，这个命令可以用来判断磁盘上的最终内容相对上次提交改了什么，却不能单独用来审查下一次提交。要看即将提交的补丁，第一行才对应这个问题；`--staged` 也可以代替 `--cached`。[Git 官方 diff 文档](https://git-scm.com/docs/git-diff/zh_HANS-CN)

这时运行 `git status --short -- settings.txt` 会看到 `MM settings.txt`。左边的 M 对应表中第一行，右边的 M 对应第二行。它们各自表示一次比较有差异，两个 M 完全可以由方向相反的修改产生。

## 提交之后，磁盘上的 2 去了哪里

留在实验仓库，提交已经暂存的 5，然后用同样的顺序再读一遍：

```sh
git commit -qm '调整重试次数'
git show HEAD:settings.txt
git show :settings.txt
cat settings.txt
git status --short -- settings.txt
```

这次前三个值依次为 5、5、2。最后一行显示 ` M settings.txt`，第一个位置是空格。新提交已经记下 5，所以暂存区和新的 HEAD 相同。工作区的 2 也还在，只是它现在相对于新提交表现为一项尚未暂存的修改。此时再运行 `git diff HEAD -- settings.txt`，就会看到从 5 改回 2 的补丁；变化的是比较基准，磁盘文件始终没有被这次提交改写。

如果你的本意是**提交前就撤回这次调整**，应停在上一个小节的 `MM` 状态。在本例中，`git restore --staged -- settings.txt` 会用 HEAD 的 2 恢复暂存区条目，同时保留工作区内容。由于工作区恰好也是 2，文件随即变成干净状态。如果磁盘上已改为 3，这条命令会留下尚未暂存的 3。[Git 官方 restore 文档](https://git-scm.com/docs/git-restore)

这里对“下一次提交”的预测有一个前提：使用普通的 `git commit -m "..."`。若给 `git commit` 加上 `-a`，它会先暂存已跟踪文件的修改和删除；若直接把已跟踪的文件路径作为提交参数，它会取指定路径的工作区内容。要按审过的暂存版本提交，先看 `git diff --cached`，再执行不带这两类参数的提交命令。[Git 官方 commit 文档](https://git-scm.com/docs/git-commit)
