# roai — Local Autonomous MCP Desktop Agent (.exe)

Zero-API, local-first autonomous AI desktop agent with continuous multi-step execution, keyless public web search, optional local LLM support (Ollama / LM Studio / llama.cpp), and automatic MCP tool discovery — pre-configured for `talktoai`:

```
mcp add talktoai -- "C:\Users\Roxanne\AppData\Local\Programs\Python\Python312\python.exe" "C:\Users\Roxanne\Videos\talktoai_bridge.py" "--mcp" "--share"
```

**No API keys or cloud AI packages.** Works offline with the built-in local engine right out of the box.

## Build `roai.exe` on GitHub Actions (3 Steps)

1. Extract this ZIP and push the folder to a new GitHub repository.
2. Open the **Actions** tab on GitHub — the **Build roai.exe (Windows)** workflow runs automatically (or click **Run workflow**).
3. Download **roai-windows-exe** from the workflow Artifacts (includes both the installer and portable `roai.exe`).
   - Tip: Push a version tag (`git tag v1.0.0 && git push origin v1.0.0`) to publish `roai.exe` directly to **GitHub Releases**.

## Optional: Run a Full Local Neural Model (Ollama / LM Studio)

- **Ollama**: Double-click `desktop/install_local_ai.bat` (or run `ollama pull qwen2.5:3b`), then open **Local AI** inside `roai.exe` and select **Ollama** (`http://127.0.0.1:11434`).
- **LM Studio / llama.cpp**: Start the local server on `http://127.0.0.1:1234/v1`, then select **LM Studio / llama.cpp** inside **Local AI**.

## Run Locally on Windows Right Now

1. Install Node.js 22+.
2. Run `npm install`, then double-click `desktop/start_roai.bat`.
   - Sets `ROAI_DESKTOP_MODE=1` automatically so `roai` spawns `talktoai_bridge.py --mcp --share`, discovers its tools, and runs continuously with zero external API keys.

## Test the `talktoai` Bridge Directly

```bat
node desktop/mcp_host.mjs
```
