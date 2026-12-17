#!/bin/sh
# bin/vibench-dispatcher of a fake package (test/admin/support/fake-package.ts): --version from its version
# file; `pair` writes <VIBENCH_HOME>/dispatcher.toml like the real one (an existing one for another Server is
# refused unless --replace) and logs the call to run/fake-pair.log; with --config it stands in for the running
# Dispatcher, marking itself online for the fake Server (run/fake-dispatcher.online) until SIGTERM.
case "$1" in
  --version)
    cat "$0.version" 2>/dev/null || echo 0.0.1 ;;
  pair)
    shift
    home=${VIBENCH_HOME:-$HOME/.vibench}
    replace=no
    server=
    code=
    while [ $# -gt 0 ]; do
      case $1 in
        --server) server=$2; shift ;;
        --code) code=$2; shift ;;
        --replace) replace=yes ;;
      esac
      shift
    done
    mkdir -p "$home/run"
    printf 'pair %s %s replace=%s no_proxy=%s\n' "$server" "$code" "$replace" "${NO_PROXY:-}" >> "$home/run/fake-pair.log"
    toml=$home/dispatcher.toml
    if [ -e "$toml" ] && [ $replace = no ]; then
      if grep -qxF "server_url = \"$server\"" "$toml"; then exit 0; fi
      echo "已有其他 Server 的配置或不完整的配置；请先检查 dispatcher.toml，未覆盖原文件" >&2
      exit 1
    fi
    if [ -e "$toml" ]; then grep -Ev '^(server_url|token|dispatcher_id|dispatcher_name) = ' "$toml" > "$toml.tmp"; else : > "$toml.tmp"; fi
    printf 'server_url = "%s"\ntoken = "tok_%s"\ndispatcher_id = "dsp_host"\ndispatcher_name = "host"\n' "$server" "$code" >> "$toml.tmp"
    mv "$toml.tmp" "$toml"
    chmod 600 "$toml"
    echo "设备配对成功" ;;
  --config)
    marker=$(dirname "$2")/run/fake-dispatcher.online
    trap 'rm -f "$marker"; kill $sleeper 2>/dev/null; exit 0' TERM INT
    : > "$marker"
    echo "fake dispatcher online"
    sleep 600 &
    sleeper=$!
    wait $sleeper ;;
  *)
    echo "fake vibench-dispatcher: $*" >&2
    exit 64 ;;
esac
