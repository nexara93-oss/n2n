@echo off
cd /d "%~dp0"
echo [wrapper] start %date% %time% >> n2n-wrapper.log
node server.js > n2n.out.log 2> n2n.err.log
echo [wrapper] node exited code %errorlevel% at %date% %time% >> n2n-wrapper.log
