@echo off
title roai — Install Local Neural AI (Ollama)
echo Checking for Ollama on this Windows PC...
where ollama >nul 2>&1
if %errorlevel% neq 0 (
  echo Ollama is not installed yet.
  echo Download it free from: https://ollama.com/download/windows
  echo After installing, run this script again to pull qwen2.5:3b (fast local tool-calling model).
  pause
  exit /b 1
)
echo Pulling fast local model qwen2.5:3b (runs 100%% offline on your PC, zero API keys)...
ollama pull qwen2.5:3b
echo.
echo Done! Open roai.exe -> Local AI -> select Ollama -> click Detect Models.
pause
