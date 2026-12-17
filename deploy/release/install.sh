#!/bin/sh
# Installs a Vibench package (kb/plans/2026-11-13-release-install/release-package.md「install.sh」, kb/docs/deployment.md
# 「安装版」): checks it against its release.json, unpacks it into ~/.vibench/versions/<version> (or
# $VIBENCH_HOME), labels and copies the two binaries to bin/, points current at it, and puts bin/ on the PATH in
# ~/.zprofile (and an existing ~/.bash_profile). No sudo, no Node, Bun or pnpm. Running it again installs the
# same package again; config.toml and the data are never touched. A host that already has data only takes the
# package it runs: another version goes through `vibench upgrade --from`, which snapshots and can roll back.
#
#   curl -fsSL <address>/install.sh | sh -s -- --package <package .tar.gz or URL> [--release <release.json or URL>]
#
# Tests: deploy/test/install.test.ts.
#
# A variable right before a non-ASCII character is written ${name}: macOS's /bin/sh is bash 3.2, which in a
# UTF-8 locale reads that character as part of the name, unbound under set -u, and the script ends with 1.
set -eu

usage() {
  cat >&2 <<'EOF'
用法：sh install.sh --package <包的 .tar.gz 文件或网址> [--release <release.json 文件或网址>]
  --release 默认是包旁边的 <名字>.release.json
EOF
}
die() {
  printf 'vibench 安装：%s\n' "$*" >&2
  exit 1
}

package=
release=
while [ $# -gt 0 ]; do
  case $1 in
    --package | --release)
      [ $# -ge 2 ] || { usage; exit 2; }
      if [ "$1" = --package ]; then package=$2; else release=$2; fi
      shift 2
      ;;
    -h | --help) usage; exit 0 ;;
    *) usage; exit 2 ;;
  esac
done
if [ -z "$package" ]; then
  printf 'vibench 安装：还没有默认的下载地址（第五期接上），用 --package 指定包的文件或网址。\n' >&2
  usage
  exit 2
fi
[ "$(uname -s)" = Darwin ] && [ "$(uname -m)" = arm64 ] ||
  die "Vibench 只支持 Apple Silicon 的 macOS，这台是 $(uname -s) $(uname -m)"

case ${HOME:-} in
  /*) ;;
  *) die "HOME 不是绝对路径：${HOME:-（没有设）}" ;;
esac
case ${VIBENCH_HOME:-} in
  '') root=$HOME/.vibench ;;
  /*) root=$VIBENCH_HOME ;;
  '~/'*) root=$HOME/${VIBENCH_HOME#\~/} ;;
  *) die "VIBENCH_HOME 必须是绝对路径或以 ~/ 开头：$VIBENCH_HOME" ;;
esac
root=${root%/}
case $root in
  *[\"\$\`\\]*) die "根目录里不能有 \" \$ \` \\：$root" ;;
esac
if [ "$root" = "$HOME/.vibench" ]; then
  path_line='export PATH="$HOME/.vibench/bin:$PATH"'
else
  path_line="export PATH=\"$root/bin:\$PATH\""
fi

work=
incoming=
cleanup() {
  if [ -n "$incoming" ]; then rm -rf "$incoming"; fi
  if [ -n "$work" ]; then rm -rf "$work"; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM
work=$(mktemp -d "${TMPDIR:-/tmp}/vibench-install.XXXXXX")

# A local file as it is; a URL downloaded into the work folder as <name>.
fetch() {
  case $1 in
    http://* | https://*)
      curl -fsSL --retry 2 -o "$work/$2" "$1" || die "下载失败：$1"
      printf '%s\n' "$work/$2"
      ;;
    *)
      [ -f "$1" ] || die "没有这个文件：$1"
      printf '%s\n' "$1"
      ;;
  esac
}
# A string or number field of a JSON file.
field() {
  plutil -extract "$2" raw -o - "$1" 2>/dev/null || die "$(basename "$1") 里没有 $2"
}

if [ -z "$release" ]; then
  case $package in
    *.tar.gz) release=${package%.tar.gz}.release.json ;;
    *) die "包的名字不是 .tar.gz 结尾，用 --release 指定它的 release.json" ;;
  esac
fi
release_file=$(fetch "$release" release.json) || exit 1
schema=$(field "$release_file" schema) || exit 1
[ "$schema" = 1 ] || die "release.json 的格式版本是 ${schema}，这个安装脚本只认 1"
version=$(field "$release_file" version) || exit 1
printf '%s\n' "$version" |
  grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$' ||
  die "release.json 里的版本号不对：$version"
expected=$(field "$release_file" sha256) || exit 1
content=$(field "$release_file" contentId) || exit 1
build=$(field "$release_file" build) || exit 1

tarball=$(fetch "$package" package.tar.gz) || exit 1
actual=$(shasum -a 256 "$tarball" | cut -d ' ' -f 1)
[ "$actual" = "$expected" ] || die "包的 SHA-256 是 ${actual}，release.json 说是 ${expected}：包不完整或不是这个版本"

if [ ! -d "$root" ]; then
  mkdir -p "$root"
  chmod 700 "$root"
fi
mkdir -p "$root/versions"
incoming=$root/versions/.incoming-$$
rm -rf "$incoming"
mkdir "$incoming"
tar -xzf "$tarball" -C "$incoming" || die "解不开包：$package"
# A package a browser downloaded carries the quarantine flag, and tar passes it on to every file.
xattr -dr com.apple.quarantine "$incoming" 2>/dev/null || true
[ "$(field "$incoming/build.json" contentId)" = "$content" ] || die "包里的 build.json 和 release.json 不是同一个构建"
[ "$(field "$incoming/build.json" build)" = "$build" ] || die "包里的 build.json 和 release.json 不是同一个提交"
[ "$(field "$incoming/build.json" platform)" = darwin-arm64 ] || die "这个包不是给 Apple Silicon 的 macOS 的"

# The data stays; only a package that fits it goes in.
database=$root/data/vibench.sqlite
if [ -e "$database" ]; then
  if [ -e "$root/current/build.json" ]; then
    if [ "$(plutil -extract contentId raw -o - "$root/current/build.json" 2>/dev/null || true)" != "$content" ]; then
      running=$(plutil -extract version raw -o - "$root/current/release.json" 2>/dev/null || printf '另一个版本')
      die "这台 Mac 已经装了 ${running}，并且有数据。换版本请用 vibench upgrade --from ${package}：它先做快照、检查新版本能不能起来，失败会自动退回"
    fi
  else
    # The package's own program reads it (apps/cli/src/entries.ts): it opens the database, the script cannot.
    "$incoming/bin/vibench" __db-tools migrations "$database" >"$work/applied.json" 2>"$work/applied.err" ||
      die "读不出库里已经有几条迁移：$(tail -n 1 "$work/applied.err")"
    applied=$(field "$work/applied.json" migrations) || exit 1
    has=$(field "$incoming/build.json" migrations) || exit 1
    [ "$applied" -le "$has" ] ||
      die "这个包比库旧：库已经有 $applied 条迁移，包只有 $has 条，装上会让旧的 Server 跑在新的表结构上。装一个更新的包"
  fi
fi

target=$root/versions/$version
if [ -d "$target" ] && [ "$(plutil -extract contentId raw -o - "$target/build.json" 2>/dev/null || true)" = "$content" ]; then
  # Already here, maybe running: leave its files alone.
  rm -rf "$incoming"
else
  if [ -e "$target" ]; then
    mv "$target" "$root/versions/.replaced-$$"
    mv "$incoming" "$target"
    rm -rf "$root/versions/.replaced-$$"
  else
    mv "$incoming" "$target"
  fi
fi
incoming=

# Each file through a temporary name and mv, so that a running service never sees half of one; each binary before
# its version file, so that an interruption leaves the label old, never new (apps/cli/AGENTS.md).
put() {
  cp "$1" "$2.tmp-$$"
  mv -f "$2.tmp-$$" "$2"
}
cp "$release_file" "$target/.release.json.tmp-$$"
mv -f "$target/.release.json.tmp-$$" "$target/release.json"
mkdir -p "$root/bin"
for name in vibench vibench-dispatcher; do
  printf '%s\n' "$version" >"$target/bin/$name.version.tmp-$$"
  mv -f "$target/bin/$name.version.tmp-$$" "$target/bin/$name.version"
  put "$target/bin/$name" "$root/bin/$name"
  chmod 755 "$root/bin/$name"
  put "$target/bin/$name.version" "$root/bin/$name.version"
done
ln -s "versions/$version" "$root/.current-$$"
mv -fh "$root/.current-$$" "$root/current"

printf '已安装 Vibench %s：%s\n' "$version" "$target"
add_path() {
  if [ -f "$1" ] && grep -qxF "$path_line" "$1"; then return 0; fi
  {
    if [ -s "$1" ]; then
      [ -z "$(tail -c 1 "$1")" ] || printf '\n'
      printf '\n'
    fi
    printf '# Vibench\n%s\n' "$path_line"
  } >>"$1"
  printf '已在 %s 末尾加上：%s\n' "$1" "$path_line"
}
add_path "$HOME/.zprofile"
if [ -f "$HOME/.bash_profile" ]; then add_path "$HOME/.bash_profile"; fi

cat <<EOF

下一步：新开一个终端窗口（或在这个终端里运行 ${path_line}），然后运行
  vibench setup
EOF
