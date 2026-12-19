#!/bin/sh
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
for py in .venv/bin/python python3.12 python3.11 python3; do
  if command -v "$py" >/dev/null 2>&1; then
    "$py" -B -X utf8 launcher.py "$@"
    status=$?
    if [ "$status" -ne 0 ] && [ -t 0 ]; then
      printf '按回车键关闭窗口。'
      read -r line
    fi
    exit "$status"
  fi
done
echo "请先安装 Python 3.12 或 3.11。"
exit 1
