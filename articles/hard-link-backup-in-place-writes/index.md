---
title: 为什么改写当前文件，硬链接备份也跟着变了
date: 2026-12-28
domain: 文件系统
tags: [Linux, 硬链接, 备份, inode]
---

周一把配置文件链接到归档目录，周二只改工作目录里的配置。等到需要恢复时，周一的归档里竟然也是周二的值。要判断这种备份能不能保留旧内容，得看两件事：建档时两个名字指向哪个文件，更新时程序究竟向哪个文件写了字节。

## 两个文件名共用一份内容

在 Linux 本地文件系统中，可以把目录项理解为一条从文件名到 inode 的记录。inode 标识该文件系统中的一个文件对象。对普通文件执行 `ln live saved` 后，目录中多了一个叫 `saved` 的名字；它和 `live` 指向同一个 inode。两个名字地位相同，删除其中一个，仍可以通过另一个打开文件。创建这个链接时并没有保存一份独立的旧内容。[Linux link(2) 手册](https://man7.org/linux/man-pages/man2/link.2.html)

排查实际归档时，可以运行 `stat -c '%d:%i %h %n' live saved`。前两项组成“设备号:inode 号”，用来比较此刻两个路径是否指向同一文件；`%h` 是该文件的硬链接数。只比较字节内容无法区分硬链接和两份恰好相同的文件。链接数也只给出数量，并不告诉你其他名字在哪个目录。

## 两种保存方式，三次读回

下面的实验使用 Linux 6.18.64、Bash 5.2.37 和 GNU coreutils 9.7。把整段粘贴到 Bash 中即可。它在支持硬链接的临时目录里操作三个普通文件名，每次都重新按路径读取 `live` 和 `saved`。先观察归档里的字母在哪一步改变，再看链接数在哪一步改变。

```bash
(
    set -eu
    work=$(mktemp -d)
    trap 'rm -rf -- "$work"' EXIT
    cd "$work"

    show() {
        printf 'live=%s  saved=%s  saved_links=%s\n' \
            "$(cat live)" "$(cat saved)" "$(stat -c %h saved)"
    }

    printf 'A' > live
    ln live saved
    show

    printf 'B' > live
    show

    printf 'C' > next
    mv -T next live
    show
)
```

```text
live=A  saved=A  saved_links=2
live=B  saved=B  saved_links=2
live=C  saved=B  saved_links=1
```

第二行解释了归档为什么会变。执行 `printf 'B' > live` 时，Shell 打开现有文件，截断其内容，然后 `printf` 写入 B。两个目录项都还指向原来的 inode，所以下一次打开 `saved` 也读到 B。哪怕工作目录和归档目录相隔多层，结果仍然相同。

第三行中，C 从一开始就写到了新文件 `next`。同一目录内的 `mv -T next live` 用新文件替换名称 `live` 原先指向的文件。此后打开 `live` 会找到 C；旧 inode 少了一个名字，仍可通过 `saved` 读到 B。**归档保住的是替换前的 B。** 第一次原地写入时，最初的 A 就已经丢失了。[Linux rename(2) 手册](https://man7.org/linux/man-pages/man2/rename.2.html)

## 什么条件下可以让多代归档共享文件

如果两代归档中的某个文件内容相同，可以让两个归档名硬链接到同一个已封存的文件。下一代内容发生变化时，给它写一个独立的新文件。这样，未变的文件可以节省空间，旧版本也有自己的名字可供恢复。成立条件是所有仍被历史版本引用的文件都停止原地更新。权限位等 inode 元数据同样共享，因此给归档内的硬链接执行 `chmod` 也会影响其他名字看到的权限。

决定能否把**仍在使用的工作文件**直接链接进归档时，值得先查写入者。一个持续持有文件描述符、定期追加日志的进程，即使工作路径后来被替换，也能继续写原先打开的文件，归档就会跟着增长。遇到这种写入方式，可以在应用暂停写入或导出一致版本后，把数据复制到独立文件，再让各代归档共享这份封存副本。想保留多个文件在同一时刻的状态，还需协调它们的写入；逐个创建硬链接只能逐个记录名称。
