#!/bin/sh
# Stands in for pkill and killall in the sessions of Vibench: this file under both names, in the first directory of the
# PATH an agent gets (kill-guard.ts). When all that a command matches was started by the session, the system's own
# command runs with the same arguments. Otherwise nothing is signalled, and the agent reads what matched and what to do.
# kb/docs/dispatcher-internals.md has the reasons. Runs in the sh of macOS (bash 3.2) and of Linux (dash).
set -f
name=${0##*/}
# A closed stderr would give its number to the next file that is opened.
[ -e /dev/fd/2 ] || exec 2>/dev/null

# The system's own is the next one on the PATH. This directory leaves the PATH: a dispatcher that runs inside of a
# session has a guard of its own before the outer one, and the two must not call each other in turns.
path=
IFS=:
for dir in $PATH; do
  [ "$dir/$name" -ef "$0" ] || path=$path${path:+:}$dir
done
unset IFS
PATH=$path
real=$(command -v "$name") || {
  echo "$name: command not found" >&2
  exit 127
}

# Not in a session of Vibench.
[ -n "$VIBENCH_AGENT_PARENT" ] || exec "$real" "$@"
# Usage and version. An empty pattern is an argument and goes on: it can match everything.
case $#:$1 in
  0: | 1:--help | 1:--version | 1:-h | 1:-V) exec "$real" "$@" ;;
esac

# To stderr. Many add 2>/dev/null to these commands, which print nothing else; the agent then reads it on stdout.
refuse() {
  if [ /dev/fd/2 -ef /dev/null ]; then printf '%s\n' "$1"; else printf '%s\n' "$1" >&2; fi
  exit 1
}

cannot_tell() {
  refuse "$name: nothing was signalled. Which processes it would match cannot be told: $1
Find them with pgrep, check the PID, start time and command line with ps, then use kill <pid>."
}

system=$(uname -s)

is_signal() {
  signal=${1#-}
  case $signal in
    "$1" | '' | -*) return 1 ;;
    *[!0-9]*) ;;
    *) return 0 ;;
  esac
  signal=$(printf %s "$signal" | tr '[:lower:]' '[:upper:]')
  case $system:${signal#SIG} in
    *:HUP | *:INT | *:QUIT | *:ILL | *:TRAP | *:ABRT | *:FPE | *:KILL | *:BUS | *:SEGV | *:SYS | *:PIPE | *:ALRM | *:TERM | \
      *:URG | *:STOP | *:TSTP | *:CONT | *:CHLD | *:TTIN | *:TTOU | *:IO | *:XCPU | *:XFSZ | *:VTALRM | *:PROF | *:WINCH | \
      *:USR1 | *:USR2 | Darwin:EMT | Darwin:INFO | \
      Linux:IOT | Linux:CLD | Linux:POLL | Linux:PWR | Linux:STKFLT | Linux:RTMIN* | Linux:RTMAX*) return 0 ;;
  esac
  return 1
}

# Read here and once more by the system's own: only a plain file has the same in it both times.
check_pidfile() {
  if [ "$1" = - ] || { [ -e "$1" ] && [ ! -f "$1" ]; }; then cannot_tell "the pidfile $1 can be read only once"; fi
}

# What pkill would signal, into $found: pgrep is the same program and takes the same arguments, less the signal and the
# options of pkill alone. An option that is not known here ends it, so that nothing is let through on a guess.
# With $every set, -n and -o are left out. Into $late: what macOS reads as patterns though it looks like options.
find_matches() {
  case $system in
    Darwin) flags=afinovxL only_pkill=Il valued=FGPUgtu ;;
    Linux) flags=finoxLA only_pkill=ec valued=FGPUgtuOsrq ;;
    *) cannot_tell "$system is not known here" ;;
  esac
  left=$# signal_may_come=1 patterns_only='' late=''
  while [ "$left" -gt 0 ]; do
    arg=$1 left=$((left - 1))
    shift
    if [ -n "$patterns_only" ]; then
      case $patterns_only$arg in after-pattern-*) late="$late $arg" ;; esac
      set -- "$@" "$arg"
      continue
    fi
    if [ -n "$signal_may_come" ] && is_signal "$arg"; then continue; fi
    # On Linux the signal can come anywhere, on macOS only first.
    [ "$system" = Linux ] || signal_may_come=
    case $arg in
      --)
        patterns_only=all
        set -- "$@" "$arg"
        ;;
      --*)
        [ "$system" = Linux ] || cannot_tell "unknown option $arg"
        option=${arg%%=*}
        case $option in
          --echo | --count) ;;
          --newest | --oldest) [ -n "$every" ] || set -- "$@" "$arg" ;;
          --full | --ignore-case | --exact | --inverse | --logpidfile | --ignore-ancestors) set -- "$@" "$arg" ;;
          --signal | --queue | --pgroup | --group | --older | --parent | --session | --terminal | --euid | --uid | \
            --pidfile | --runstates | --cgroup | --ns | --nslist)
            value=${arg#*=}
            if [ "$option" = "$arg" ]; then
              [ "$left" -gt 0 ] || cannot_tell "$option has no value"
              value=$1 left=$((left - 1))
              shift
            fi
            case $option in
              --signal | --queue) continue ;;
              --pidfile) check_pidfile "$value" ;;
            esac
            set -- "$@" "$option=$value"
            ;;
          *) cannot_tell "unknown option $arg" ;;
        esac
        ;;
      -?*)
        letters=${arg#-}
        while [ -n "$letters" ]; do
          value=${letters#?}
          letter=${letters%"$value"}
          letters=$value
          case $only_pkill in *"$letter"*) continue ;; esac
          case $every$letter in every[no]) continue ;; esac
          case $flags in *"$letter"*)
            set -- "$@" "-$letter"
            continue
            ;;
          esac
          case $valued in *"$letter"*) ;; *) cannot_tell "unknown option -$letter" ;; esac
          letters=
          if [ -z "$value" ]; then
            [ "$left" -gt 0 ] || cannot_tell "-$letter has no value"
            value=$1 left=$((left - 1))
            shift
          fi
          case $letter in
            q) continue ;;
            F) check_pidfile "$value" ;;
          esac
          set -- "$@" "-$letter" "$value"
        done
        ;;
      *)
        set -- "$@" "$arg"
        [ "$system" = Linux ] || patterns_only=after-pattern
        ;;
    esac
  done
  # exec: on Linux pgrep also finds the processes above it, and a shell in between would have the pattern in its arguments.
  found=$(exec pgrep "$@" 2>&1)
  [ $? -le 1 ] || cannot_tell "$found"
}

every=
if [ "$name" = killall ]; then
  [ "$system" = Darwin ] || refuse "killall: nothing was signalled. What killall would match cannot be told on this system.
Use pkill -x <name>: it ends the processes of this session, and names the others when they match too."
  # -s only prints what it would do. The answers are for -I, which asks about each process.
  found=$(yes | "$real" -s "$@" 2>/dev/null)
else
  find_matches "$@"
  # On Linux this script, which has the pattern in its arguments, can be the newest or the oldest. The system's own would
  # have taken another one instead: look at all it can be.
  if [ "$found" = $$ ]; then
    every=every
    find_matches "$@"
  fi
fi

# Started by the session is what runs below its agent, and the agent is the process above this one that the dispatcher
# started. Prints "own" when there is nothing else, or what to tell the agent; nothing without a list of processes.
# In the C locale, so that no command line can stop awk.
report=$(
  {
    printf '%s\n' "$found" --
    LC_ALL=C ps -axww -o pid= -o ppid= -o command=
  } | LC_ALL=C awk -v name="$name" -v self=$$ -v dispatcher="$VIBENCH_AGENT_PARENT" '
    function under(pid, top,   steps) {
      for (; pid > 1 && steps < 1000; steps++) {
        if (pid == top) return 1
        pid = parent[pid] + 0
      }
      return 0
    }
    $0 == "--" { listing = 1; next }
    !listing && /^[0-9]+$/ { found[++count] = $1 + 0 }
    # As killall -s prints it, after the question of -I if there is one.
    !listing && /kill -.* [0-9]+$/ { found[++count] = $NF + 0 }
    listing && $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ {
      pid = $1 + 0
      parent[pid] = $2 + 0
      sub(/^ *[0-9]+ +[0-9]+ +/, "")
      command[pid] = substr($0, 1, 80)
    }
    END {
      if (!(self in parent)) exit
      for (agent = self; agent > 1 && parent[agent] != dispatcher + 0 && steps < 1000; steps++) agent = parent[agent] + 0
      if (agent <= 1 || parent[agent] != dispatcher + 0) agent = 0
      for (i = 1; i <= count; i++) {
        pid = found[i]
        # Gone by now, or this script and what it runs: the system itself is not in its own list.
        if (!(pid in parent) || under(pid, self)) continue
        total++
        if (agent && pid != agent && under(pid, agent)) {
          # Without the shell that runs this command.
          if (!under(self, pid)) own = own " " pid
          continue
        }
        others++
        if (pid == agent) itself = "\n  " pid " " command[pid] "  (the agent of this session)"
        else if (shown < 5) { shown++; list = list "\n  " pid " " command[pid] }
      }
      if (!others) { print "own"; exit }
      more = others > shown + (itself != "") ? ", for example:" : ":"
      if (!agent)
        print name ": nothing was signalled. This command no longer runs under the agent of a session, so none of the " \
          "processes it matches (" total ") can be told to be its own" more itself list
      else if (total == 1) print name ": nothing was signalled. The one process it matches was not started by this session:" itself list
      else print name ": nothing was signalled. " others " of the " total " matching processes " (others == 1 ? "was" : "were") \
        " not started by this session" more itself list
      if (own != "") print "Started by this session, end them by PID: kill" own
      print "Before ending any other process, check its PID, start time and command line with ps, then use kill <pid>. " \
        "One that an earlier command left in the background (&, nohup) also counts as not started by this session."
    }'
)

case $report in
  own) exec "$real" "$@" ;;
  '') cannot_tell 'the processes could not be listed' ;;
esac
[ -z "$late" ] || report="$report
On macOS, pkill reads what comes after the first pattern as patterns too, here:$late. Options go before the pattern."
refuse "$report"
