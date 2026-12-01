---
title: 同一个 Linux 文件，为什么 ls 显示 1 MiB，du 却显示 0？
date: 2026-12-01
domain: 文件系统
tags: [Linux, 稀疏文件, du, 文件复制]
---

一个长度为 1 MiB 的文件，可以从头到尾读出 1,048,576 个字节，同时让 `du` 报告占用为 0。排查镜像或备份的体积时，要先分清两个问题：程序能从文件中读出多少字节？文件系统为这些内容分配了多少空间？稀疏文件能让两个答案相差很大，甚至复制前后也会变。

## 先让文件有长度

以下命令依次在同一个 shell 中运行。实测环境为 Linux 6.18.57、GNU coreutils 9.7，`/tmp` 使用 tmpfs。先进入一个新目录，把空文件的长度设为 1 MiB，再让两个工具都以字节为单位显示结果。

```bash
workdir=$(mktemp -d /tmp/sparse-demo.XXXXXXXX)
cd "$workdir" || exit 1
truncate -s 1M disk.img
ls -l --block-size=1 disk.img
du -B1 disk.img
du --apparent-size -B1 disk.img
```

`ls` 的长度列是 `1048576`，两条 `du` 命令依次给出 `0` 和 `1048576`。前一条统计文件系统计入该文件的已分配空间，`-B1` 让它以字节显示。后一条加上 `--apparent-size`，改为统计逻辑长度。由此可以排除单位换算造成的差异。[GNU du 的选项说明](https://man7.org/linux/man-pages/man1/du.1.html)

逻辑长度确定了文件结束的位置。调用方从偏移 0 开始读，会一直读到偏移 1,048,575，再往后才到文件末尾。扩展出来的区域读作零字节，支持稀疏文件的文件系统可以把整段留作**空洞**，省去逐块存放零的成本。这里的占用为 0 只描述该文件的已分配块，目录项和文件元数据仍然存在。[Linux truncate 的扩展语义](https://man7.org/linux/man-pages/man2/truncate.2.html)

## 只在末尾写一个字节

在偏移 1,048,575 写入字母 A。这个位置原本就在文件内，写入后长度应当保持不变。下面先读末尾四个字节，再查看文件的分配情况。

```bash
printf A | dd of=disk.img bs=1 seek=1048575 conv=notrunc,fsync status=none
od -An -tx1 -j 1048572 -N4 disk.img
stat -c 'length=%s blocks=%b unit=%B' disk.img
```

`bs=1` 让 `seek` 的单位变成一个字节，`notrunc` 保留已有文件。读回的四个字节是 `00 00 00 41`。最后的 `41` 是 A，前面的三个零和写入前一样。此时 `stat` 输出 `length=1048576 blocks=8 unit=512`。

`%b` 是已分配块数，`%B` 是这个计数所用的单位。两者相乘得到 4,096 字节。这里的 512 是记账单位，一次单字节写入的空间成本要看实际分配结果。这个 tmpfs 为末尾分配了 4 KiB，文件前部仍可保留空洞。现在到末尾附近读一个零，单看这个值，已经分不清它来自空洞，还是来自已分配页中未改动的位置。[GNU stat 的格式字段](https://man7.org/linux/man-pages/man1/stat.1.html)

## 字节相同的副本可以占用不同空间

沿用刚才的文件做两次复制。第一次让 `dd` 顺序读出所有字节，按 64 KiB 一块写到新文件。第二次让 GNU `cp` 识别足够长的连续零区，在目标文件系统支持时将它们写成空洞。`--reflink=never` 排除共享数据块的克隆路径，便于观察稀疏复制本身。

```bash
dd if=disk.img of=copy.img bs=64K conv=fsync status=none
cp --sparse=always --reflink=never copy.img sparse.img
cmp disk.img copy.img && cmp copy.img sparse.img
du -B1 disk.img copy.img sparse.img
```

两次 `cmp` 均成功，三个文件读出来的字节完全相同。它们在这次实验中的空间占用如下。

| 文件 | 逻辑长度（字节） | 已分配空间（字节） |
| --- | ---: | ---: |
| 仅在末尾写入 A 的 `disk.img` | 1,048,576 | 4,096 |
| 顺序写满的 `copy.img` | 1,048,576 | 1,048,576 |
| 重新生成空洞的 `sparse.img` | 1,048,576 | 4,096 |

第一份副本膨胀发生在写入端。读取接口已经把空洞呈现为一串零，`dd` 逐块写出时，目标文件系统为这些零也分配了空间。第二次复制可以根据连续的零重新生成空洞，即使源文件对应区域确实分配过块。因此，占用数字相同也不能证明两个文件的空洞位置逐段相同。

备份镜像时，若关心恢复后能否读回原始数据，可以用 `cmp` 核对内容。若还要判断恢复盘的空间是否够用，应当用实际恢复工具在目标文件系统试一次，再用 `du -B1` 查看结果。这里的 4,096 字节是当前 tmpfs 的观测值；目标文件系统和复制方式共同决定最终占用。
