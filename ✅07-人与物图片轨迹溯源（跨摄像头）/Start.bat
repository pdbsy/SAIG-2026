@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -B launcher.py %*
  goto done
)
py -3.12 -V >nul 2>&1
if not errorlevel 1 (
  py -3.12 -B launcher.py %*
  goto done
)
py -3.11 -V >nul 2>&1
if not errorlevel 1 (
  py -3.11 -B launcher.py %*
  goto done
)
python -B launcher.py %*
:done
set "result=%errorlevel%"
if not "%result%"=="0" (
  echo 请检查是否已安装 Python 3.12 或 3.11 并完整解压。
  if "%~1"=="" pause
)
popd
exit /b %result%
