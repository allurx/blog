#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/wait.h>
#include <unistd.h>

static void fail(const char *operation) {
    perror(operation);
    exit(EXIT_FAILURE);
}

static void close_fd(int fd) {
    if (close(fd) == -1) fail("close");
}

static pid_t start_writer(int p[2], const char *data, size_t length) {
    pid_t child = fork();
    if (child == -1) fail("fork");
    if (child != 0) return child;

    if (close(p[0]) == -1) _exit(1);
    size_t sent = 0;
    while (sent < length) {
        ssize_t n = write(p[1], data + sent, length - sent);
        if (n == -1 && errno == EINTR) continue;
        if (n <= 0) _exit(2);
        sent += (size_t)n;
    }
    if (close(p[1]) == -1) _exit(3);
    _exit(0);
}

static void wait_ok(pid_t child) {
    int status;
    while (waitpid(child, &status, 0) == -1) {
        if (errno != EINTR) fail("waitpid");
    }
    if (!WIFEXITED(status) || WEXITSTATUS(status) != 0) {
        fprintf(stderr, "writer failed (wait status %d)\n", status);
        exit(EXIT_FAILURE);
    }
}

static ssize_t read_retry(int fd, char *buffer, size_t size) {
    ssize_t n;
    do {
        n = read(fd, buffer, size);
    } while (n == -1 && errno == EINTR);
    return n;
}

// 只在非阻塞读端上使用。即使 poll 没有报告事件，也试读一次。
static void probe(int fd) {
    struct pollfd event = { .fd = fd, .events = POLLIN };
    while (poll(&event, 1, 0) == -1) {
        if (errno != EINTR) fail("poll");
    }
    if (event.revents & (POLLERR | POLLNVAL)) {
        fprintf(stderr, "unexpected poll events: %d\n", event.revents);
        exit(EXIT_FAILURE);
    }
    printf("  IN=%d HUP=%d  ", (event.revents & POLLIN) != 0,
                              (event.revents & POLLHUP) != 0);

    char buffer[8];
    ssize_t n = read_retry(fd, buffer, sizeof buffer);
    if (n > 0) {
        printf("read=%zd (%.*s)\n", n, (int)n, buffer);
    } else if (n == 0) {
        puts("read=0 (EOF)");
    } else if (errno == EAGAIN) {
        puts("read=-1 (EAGAIN)");
    } else {
        fail("read");
    }
}

static void compare(bool keep_writer) {
    int p[2];
    if (pipe2(p, O_CLOEXEC | O_NONBLOCK) == -1) fail("pipe2");
    pid_t child = start_writer(p, "OK", 2);
    if (!keep_writer) close_fd(p[1]);

    // 新管道只写两个字节。先回收子进程，固定两次观测的起点。
    wait_ok(child);
    puts(keep_writer ? "parent keeps writer" : "parent closes writer");
    probe(p[0]);
    probe(p[0]);
    if (keep_writer) {
        close_fd(p[1]);
        puts("parent closes remaining writer");
        probe(p[0]);
    }
    close_fd(p[0]);
}

static void drain_before_wait(void) {
    int p[2];
    if (pipe2(p, O_CLOEXEC) == -1) fail("pipe2");
    int capacity = fcntl(p[0], F_GETPIPE_SZ);
    if (capacity == -1) fail("F_GETPIPE_SZ");
    size_t length = (size_t)capacity + 1;
    char *data = calloc(length, 1);
    if (data == NULL) fail("calloc");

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

    printf("drain before wait: capacity=%d received=%zu\n", capacity, received);
    if (received != length) exit(EXIT_FAILURE);
}

int main(void) {
    compare(true);
    compare(false);
    drain_before_wait();
    return 0;
}
