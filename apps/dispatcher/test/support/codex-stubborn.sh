#!/bin/sh
# An app-server without a network that outlives the end of its stdin and SIGTERM: account/read is never answered, a
# turn starts and does not end. A shell, and run as it is (no wrapper written per test): it is there in milliseconds.
trap '' TERM
answer() { printf '{"id":%s,"result":%s}\n' "$id" "$1"; }
while read -r line; do
  case $line in *'"id":'*) ;; *) continue ;; esac
  id=${line#*'"id":'}
  id=${id%%[,\}]*}
  case $line in
    *'"method":"account/read"'*) ;;
    *'"method":"initialize"'*) answer '{"userAgent":"vibench/0.179.0"}' ;;
    *'"method":"getAuthStatus"'*) answer '{"authMethod":"chatgpt","authToken":null,"requiresOpenaiAuth":true}' ;;
    *'"method":"accountSession/list"'*) answer '{"activeSessionId":null,"sessions":[]}' ;;
    *'"method":"model/list"'*) answer '{"data":[],"nextCursor":null}' ;;
    *'"method":"thread/start"'*)
      answer '{"thread":{"id":"thread-1"},"model":"gpt-6.1-sol","modelProvider":"openai","reasoningEffort":null,"cwd":"/tmp"}'
      ;;
    *'"method":"turn/start"'*) answer '{"turn":{"id":"turn-1","status":"inProgress"}}' ;;
    *) answer '{}' ;;
  esac
done
# A failed test does not end it: it goes by itself, long after any test is over.
exec sleep 30
