---
title: 子进程已经退出，为什么管道还读不到 EOF？
date: 2027-01-02
domain: Linux
tags: [匿名管道, fork, read, poll, EOF]
---

子进程往管道里写了两个字节 `OK`，关闭写端，正常退出。父进程已经用 `waitpid()` 收到了退出状态。它拿一个 8 字节的缓冲区去读，第一次 `read()` 返回 2，第二次却一直等着。

先看看父进程把 `close()` 写在了哪里。如果它打算读到文件结束（EOF）以后再把管道两端一起关掉，它等的恰好就是自己还没执行的那次 `close()`。

## 父进程手里也有一个写端

假设父子进程各有一个线程，数据只从子进程流向父进程。父进程调用 `pipe(p)` 得到读端 `p[0]` 和写端 `p[1]`，再调用 `fork()`。子进程继承了两个文件描述符，父进程原来的两个描述符也都还在。即使代码里只有子进程调用了 `write()`，父进程仍有能力往同一条管道写数据。[Linux 的描述符继承规则](https://man7.org/linux/man-pages/man2/fork.2.html)

子进程一启动就关掉读端，父进程暂时把两个描述符都留着。现在让父进程读完 `OK` 就关掉写端，看看这次关闭前后有什么区别。

| 刚完成的操作 | 管道中未读的字节 | 谁还持有写端 |
| --- | --- | --- |
| 子进程写入 `OK` | `OK` | 父进程、子进程 |
| 子进程关闭写端并退出 | `OK` | 父进程 |
| 父进程读走两个字节 | 空 | 父进程 |
| 父进程关闭自己的写端 | 空 | 无 |

表格最后两行，管道里都没有数据。区别在于，父进程只要还握着写端，就随时可能再写入。开头的程序停在了倒数第二行。父进程又调用了一次阻塞式 `read()`，唯一能关掉这个写端的线程就停在了那里。

父进程可以在 `fork()` 成功后立即关掉用不上的 `p[1]`。等子进程退出，父进程读走 `OK`，管道就满足了 EOF 的两个条件。**字节已经读完，写端的最后一个引用也已经释放。** [Linux 管道的读写语义](https://man7.org/linux/man-pages/man7/pipe.7.html)

这里讨论的是 Linux 上普通的匿名管道，按字节流读取，每次请求的长度都大于零。请求 8 字节却只读到 2 字节，这叫短读。写端仍然打开时也会发生短读，只有后续的 `read()` 返回 0 才能确认 EOF。[`read(2)` 的返回值](https://man7.org/linux/man-pages/man2/read.2.html)

## 让第二次读取立即给出结果

为了能在同一段程序里走完表格的最后两行，可以把读端设为非阻塞。管道空了但写端仍在时，`read()` 会返回 `-1` 并把 `errno` 设为 `EAGAIN`。父进程于是有机会关掉写端，再读一次。

[pipe-eof.c](./pipe-eof.c) 里的 `compare` 函数用 `pipe2(p, O_CLOEXEC | O_NONBLOCK)` 新建管道，两端都设为非阻塞。子进程只写 `OK`，空管道容得下这两个字节。两组实验都先用 `waitpid()` 确认子进程正常退出，再观察读端。这样就排除了“第二次读取时子进程还没来得及退出”的解释。两组之间只改变了父进程关闭写端的时机。

每次试读前，`probe` 都用超时为零的 `poll()` 查看读端当前的状态。输出里的 `IN` 表示 `POLLIN`，有数据可读。`HUP` 表示 `POLLHUP`，在这条管道上意味着写端已经全部关闭。程序只订阅了 `POLLIN`，内核仍会在 `revents` 中报告 `POLLHUP`。即便两位都是零，实验也会调用一次非阻塞的 `read()`。[`poll(2)` 的事件定义](https://man7.org/linux/man-pages/man2/poll.2.html)

下面的结果来自 Debian 13.7 x86-64，Linux 6.18.64、glibc 2.41、GCC 14.2.0。源码开头定义了 `_GNU_SOURCE`，用来启用 `pipe2()` 和 `F_GETPIPE_SZ` 等 Linux 接口。把附件保存到当前目录后执行以下命令。

```sh
gcc -std=c17 -O2 -Wall -Wextra -Werror -pedantic pipe-eof.c -o pipe-eof
./pipe-eof
```

先看前两组输出。

```text
parent keeps writer
  IN=1 HUP=0  read=2 (OK)
  IN=0 HUP=0  read=-1 (EAGAIN)
parent closes remaining writer
  IN=0 HUP=1  read=0 (EOF)
parent closes writer
  IN=1 HUP=1  read=2 (OK)
  IN=0 HUP=1  read=0 (EOF)
```

第一组里，子进程早已退出。父进程的第二次读取仍然得到了 `EAGAIN`，直到它关掉自己的写端，下一次读取才返回 0。换回阻塞读取，程序就会卡在原本返回 `EAGAIN` 的位置。

第二组里，父进程在第一次读取前就关闭了自己的写端。此时 `IN` 和 `HUP` 同时为 1。若事件循环看到 `POLLHUP` 就关闭读端，会把完整的 `OK` 丢掉。

## 为什么挂断和可读能同时出现

在 Linux 6.18.64 中，创建匿名管道时，内核把 `pipe->writers` 设为 1。`fork()` 之后，父子进程各自的 `p[1]` 指向同一个打开的文件对象，这个计数仍是 1。第一组里，子进程关掉自己的描述符时，父进程还引用着这个对象。等到父进程也关掉写端，对象最终释放，`pipe_release` 才把 `pipe->writers` 减到 0。[管道初始化](https://github.com/gregkh/linux/blob/v6.18.64/fs/pipe.c#L902-L905)、[文件对象的释放](https://github.com/gregkh/linux/blob/v6.18.64/fs/file_table.c#L479-L505)和[管道写端的计数](https://github.com/gregkh/linux/blob/v6.18.64/fs/pipe.c#L725-L739)

`pipe_poll` 用两个独立的条件设置读端事件。缓冲区非空就报告可读。对这里新建的匿名管道，最后一个写端关闭时，内核还会报告挂断。前一个条件看已经写进来的字节，后一个条件看还有没有写入者，所以两个条件可以同时成立。[`pipe_poll` 的读端判断](https://github.com/gregkh/linux/blob/v6.18.64/fs/pipe.c#L685-L693)

再看实际搬运字节的 `anon_pipe_read`。它先尝试从管道缓冲区复制数据，累计本次读到的字节数。缓冲区空了以后，如果写端已经全部关闭，就带着累计值退出循环。第二组第一次调用已经复制了 2 字节，返回值就是 2。下一次从空管道开始，累计值才是 0。[`anon_pipe_read` 的读取循环](https://github.com/gregkh/linux/blob/v6.18.64/fs/pipe.c#L321-L389)

因此，使用非阻塞读端的事件循环可以在收到 `POLLIN` 或 `POLLHUP` 时进入同一个读取循环。读到正数就处理这批字节并继续读，遇到 `EINTR` 重试，遇到 `EAGAIN` 就回到事件循环等下一次通知。返回 0 时才结束这条输入流，其他错误单独处理。

## 数据多了，先等子进程也会卡住

前两组故意先调用 `waitpid()` 来固定观测时机。收集子进程的大段输出时，即使父进程已经关闭了自己的写端，照搬这个顺序也可能让父子进程互相等待。

设管道容量为 $C$ 字节，子进程要用阻塞写入发完 $C+1$ 字节才退出。父进程一直等它退出，管道就一直没人读。子进程至少还有一个字节写不进去，也就走不到退出那一步。

附件最后的 `drain_before_wait` 使用阻塞管道。它通过 `fcntl(p[0], F_GETPIPE_SZ)` 查询本次容量，准备比容量多一个字节的数据。`start_writer` 创建子进程，由子进程循环写完这些字节，关闭写端并退出。下面是父进程收取数据的部分，`read_retry` 会在 `EINTR` 时重试，`wait_ok` 负责回收子进程并检查退出状态。[查询管道容量](https://man7.org/linux/man-pages/man2/F_GETPIPE_SZ.2const.html)

```c
pid_t child = start_writer(p, data, length);
close_fd(p[1]);
free(data);

char buffer[4096];
size_t received = 0;
for (;;) {
    ssize_t n = read_retry(p[0], buffer, sizeof buffer);
    if (n == -1) fail("read");
    if (n == 0) break;
    received += (size_t)n;
}
close_fd(p[0]);
wait_ok(child);
```

这里的 `free(data)` 释放的是父进程那份发送缓冲区，`fork()` 后子进程有独立的地址空间。父进程随即开始读取，给还在写入的子进程腾出空间。等子进程关闭写端，父进程读完剩下的数据，见到 EOF 后才调用 `waitpid()`。程序最后一行记录了这次的容量和实际收到的字节数。

```text
drain before wait: capacity=65536 received=65537
```

换台机器，容量可能不同。这里要核对的是 `received` 比 `capacity` 恰好多 1。实际收集输出时，父进程无需预先知道总长度。EOF 说明这条管道里的数据收完了。子进程即使写到一半出错退出，父进程也可能读到 EOF，所以还要单独检查退出状态。

## 关掉了原来的写端，副本还在哪里

如果程序依然停在最后一批数据之后，可以沿着 `p[1]` 找找它的副本。例如写端是描述符 4，子进程成功执行 `dup2(4, STDOUT_FILENO)` 后，即便关掉 4，描述符 1 仍指向写端。这个子进程如果又启动了后台进程，后者就可能带着这份标准输出继续运行。[`dup2` 如何复制描述符](https://man7.org/linux/man-pages/man2/dup.2.html)

实验中的 `O_CLOEXEC` 给管道两端的初始描述符加上了 `FD_CLOEXEC` 标志，成功执行 `execve()` 时才会自动关闭它们。单独调用 `fork()` 仍会继承这两个描述符。至于从 4 复制出来的 1，`dup2()` 会清掉新描述符上的这个标志，所以它还能跟着后台进程跨过 `execve()`。[`pipe2` 的标志](https://man7.org/linux/man-pages/man2/pipe.2.html)和 [`FD_CLOEXEC` 的生效时机](https://man7.org/linux/man-pages/man2/F_GETFD.2const.html)

如果后台进程的输出不属于这次收集的内容，就在启动它时把标准输出重定向到别处。否则父进程读完 `OK` 之后，等的可能是一个从头到尾都没往管道里写过一个字节的后台进程。
