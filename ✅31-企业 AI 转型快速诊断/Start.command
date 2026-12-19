#!/bin/sh
cd -P "$(dirname "$0")" || exit 1
for py in python3 /opt/homebrew/bin/python3 /usr/local/bin/python3 /Library/Frameworks/Python.framework/Versions/Current/bin/python3; do
    if command -v "$py" >/dev/null 2>&1 && "$py" -B -c 'import sys; sys.exit(sys.version_info < (3,11))' 2>/dev/null; then
        "$py" -B -X utf8 launcher.py "$@"
        result=$?
        if [ "$result" != 0 ] && [ -t 0 ]; then
            printf '\nPress Return to close. '
            read -r line
        fi
        exit "$result"
    fi
done
printf '%s\n' '请安装 Python 3.11 或以上版本。 https://www.python.org/downloads/'
if [ -t 0 ]; then read -r line; fi
exit 1
