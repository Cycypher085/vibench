#include <errno.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sysexits.h>
#include <sys/wait.h>
#include <unistd.h>

// Resolve the installed sibling, never a program from argv, PATH or VIBENCH_HOME.
static int program_path(char path[PATH_MAX], const char *name) {
    char exe[PATH_MAX];
    uint32_t size = sizeof(exe);
    if (_NSGetExecutablePath(exe, &size) != 0 || !realpath(exe, path)) return -1;
    const char suffix[] = "/Vibench.app/Contents/MacOS/Vibench";
    size_t end = strlen(path);
    if (end < sizeof(suffix) || strcmp(path + end - (sizeof(suffix) - 1), suffix)) return -1;
    path[end - (sizeof(suffix) - 1)] = '\0';
    return strlcat(path, name, PATH_MAX) < PATH_MAX ? 0 : -1;
}

static volatile sig_atomic_t child_pid;

static void forward(int sig) {
    int saved = errno;
    if (sig != SIGCHLD) kill(child_pid, sig);
    errno = saved;
}

// Stay alive as the responsible process. service-run owns the shutdown deadline.
static int supervise(pid_t child, const sigset_t *mask) {
    child_pid = child;
    for (;;) {
        int status;
        pid_t result = waitpid(child, &status, WNOHANG);
        if (result == child) {
            if (WIFEXITED(status)) return WEXITSTATUS(status);
            if (WIFSIGNALED(status)) return 128 + WTERMSIG(status);
        }
        if (result < 0) {
            if (errno == EINTR) continue;
            return EX_OSERR;
        }
        // Handlers run only while suspended, never after waitpid has reaped the pid.
        sigsuspend(mask);
    }
}

int main(int argc, char **argv) {
    if (argc == 1) return 0;
    if (argc != 2) return EX_USAGE;
    int dispatcher = !strcmp(argv[1], "dispatcher");
    if (!dispatcher && strcmp(argv[1], "permission-probe")) return EX_USAGE;
    char path[PATH_MAX];
    if (program_path(path, dispatcher ? "/bin/vibench" : "/bin/vibench-dispatcher")) return EX_CONFIG;

    // Block before fork so neither a fast exit nor a stop during startup is lost.
    sigset_t signals, old;
    sigemptyset(&signals);
    sigaddset(&signals, SIGTERM);
    sigaddset(&signals, SIGINT);
    sigaddset(&signals, SIGHUP);
    sigaddset(&signals, SIGCHLD);
    if (sigprocmask(SIG_BLOCK, &signals, &old) < 0) return EX_OSERR;
    // Darwin can discard SIGCHLD with its default disposition even when blocked.
    struct sigaction action = { .sa_handler = forward, .sa_mask = signals, .sa_flags = SA_NOCLDSTOP };
    if (sigaction(SIGCHLD, &action, NULL) || sigaction(SIGTERM, &action, NULL) ||
        sigaction(SIGINT, &action, NULL) || sigaction(SIGHUP, &action, NULL)) return EX_OSERR;
    pid_t child = fork();
    if (child < 0) return EX_OSERR;
    if (child == 0) {
        signal(SIGCHLD, SIG_DFL);
        signal(SIGTERM, SIG_DFL);
        signal(SIGINT, SIG_DFL);
        signal(SIGHUP, SIG_DFL);
        if (sigprocmask(SIG_SETMASK, &old, NULL) < 0) _exit(EX_OSERR);
        if (dispatcher) execl(path, path, "service-run", "dispatcher", (char *)NULL);
        else execl(path, path, "permission-probe", (char *)NULL);
        perror(path);
        _exit(EX_UNAVAILABLE);
    }
    sigdelset(&old, SIGCHLD);
    sigdelset(&old, SIGTERM);
    sigdelset(&old, SIGINT);
    sigdelset(&old, SIGHUP);
    return supervise(child, &old);
}
