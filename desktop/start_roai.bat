@echo off
title roai — Local Autonomous MCP Agent (Zero API)
set ROAI_DESKTOP_MODE=1
echo Starting roai local desktop server with ZERO cloud API keys required...
echo Built-in local engine + MCP stdio bridge are enabled automatically.
echo Optional: Run desktop\install_local_ai.bat to pull a local Ollama model (qwen2.5:3b).
echo.
npm run dev
pause
