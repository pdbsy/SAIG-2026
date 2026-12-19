@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
py -3 -B -c "import sys;sys.exit(sys.version_info < (3,11))" >nul 2>&1
if not errorlevel 1 (
    py -3 -B -X utf8 launcher.py %*
    goto done
)
python -B -c "import sys;sys.exit(sys.version_info < (3,11))" >nul 2>&1
if not errorlevel 1 (
    python -B -X utf8 launcher.py %*
    goto done
)
echo 请先安装 Python 3.11 或更高版本。 https://www.python.org/downloads/
popd
pause
exit /b 1
:done
set "rc=%errorlevel%"
popd
if not "%rc%"=="0" pause
exit /b %rc%
