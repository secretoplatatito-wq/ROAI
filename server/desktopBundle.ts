import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { DesktopBundleFile } from '../src/types.ts';

export function getDesktopBundleFiles(): DesktopBundleFile[] {
  const workflowYml = `name: Build roai.exe (Windows)

on:
  push:
    branches: [ main, master ]
    tags: [ 'v*' ]
  workflow_dispatch:

permissions:
  contents: write

jobs:
  build-windows-exe:
    runs-on: windows-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Install dependencies
        run: npm install --no-audit --no-fund

      - name: Install Electron & electron-builder
        run: npm install --save-dev --no-audit --no-fund electron@^35.0.0 electron-builder@^26.0.0

      - name: Build roai web UI & local server
        run: |
          npm run build
          npm run build:server

      - name: Package roai.exe (NSIS + Portable)
        env:
          CSC_IDENTITY_AUTO_DISCOVERY: false
        run: npx electron-builder --win nsis portable --config electron/builder.json --publish never

      - name: Upload roai.exe artifact
        uses: actions/upload-artifact@v4
        with:
          name: roai-windows-exe
          path: |
            release/*.exe
            release/*.blockmap
          if-no-files-found: error

      - name: Publish GitHub Release (on tags)
        if: startsWith(github.ref, 'refs/tags/v')
        uses: softprops/action-gh-release@v2
        with:
          files: release/*.exe
`;

  const electronMain = `const { app, BrowserWindow, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

let serverHandle = null;
let mainWindow = null;

function getLogFile() {
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, 'roai.log');
  } catch {
    return path.join(require('os').tmpdir(), 'roai.log');
  }
}

function log(message) {
  const line = \`[\${new Date().toISOString()}] \${message}\\n\`;
  try {
    process.stdout.write(line);
  } catch {}
  try {
    fs.appendFileSync(getLogFile(), line, 'utf8');
  } catch {}
}

function showFatalError(title, detail) {
  log(\`FATAL: \${title} - \${detail}\`);
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const escaped = String(detail).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      mainWindow.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent(
            \`<html><body style="background:#0B0D11;color:#E5E7EB;font-family:Segoe UI,sans-serif;padding:32px;margin:0"><h2 style="margin-top:0;color:#F87171">\${title}</h2><p style="color:#9CA3AF">Log saved to: \${getLogFile()}</p><pre style="background:#11151C;border:1px solid #1F2937;padding:16px;border-radius:8px;overflow:auto;white-space:pre-wrap">\${escaped}</pre></body></html>\`
          )
      );
      bringWindowToFront();
      return;
    }
  } catch {}
  try {
    dialog.showErrorBox(title, \`\${detail}\\n\\nLog: \${getLogFile()}\`);
  } catch {}
}

function bringWindowToFront() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.setAlwaysOnTop(true);
  mainWindow.setAlwaysOnTop(false);
}

function loadLocalEnv() {
  const envPath = path.join(process.resourcesPath, '.env');
  const fallbackEnvPath = path.join(app.getAppPath(), '.env');
  const target = fs.existsSync(envPath) ? envPath : fs.existsSync(fallbackEnvPath) ? fallbackEnvPath : null;
  if (!target) return;
  for (const line of fs.readFileSync(target, 'utf8').split(/\\r?\\n/)) {
    const match = line.match(/^\\s*([A-Z0-9_]+)\\s*=\\s*(.*)\\s*$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

async function startEmbeddedServer() {
  const appRoot = app.getAppPath();
  process.env.NODE_ENV = 'production';
  process.env.ROAI_DESKTOP_MODE = '1';
  process.env.ROAI_EMBEDDED = '1';
  process.env.ROAI_HOST = '127.0.0.1';
  process.env.ROAI_ROOT_DIR = appRoot;
  loadLocalEnv();

  const bundledCjs = path.join(appRoot, 'dist-server', 'server.cjs');
  log(\`Loading server bundle: \${bundledCjs} (exists=\${fs.existsSync(bundledCjs)})\`);
  if (!fs.existsSync(bundledCjs)) {
    throw new Error(\`Missing server bundle at \${bundledCjs}\`);
  }

  const serverModule = require(bundledCjs);
  if (typeof serverModule.startRoaiServer !== 'function') {
    throw new Error('server.cjs does not export startRoaiServer');
  }

  // Port 0 guarantees a free loopback port with zero conflicts
  serverHandle = await serverModule.startRoaiServer({
    port: 0,
    host: '127.0.0.1',
    rootDir: appRoot,
  });
  log(\`Embedded server ready on http://127.0.0.1:\${serverHandle.port}\`);
  return serverHandle.port;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    center: true,
    show: true,
    backgroundColor: '#0B0D11',
    title: 'roai',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-fail-load', (_event, code, desc, validatedUrl) => {
    log(\`did-fail-load: \${code} \${desc} (\${validatedUrl})\`);
    if (code !== -3) {
      showFatalError('roai UI failed to load', \`Error \${code}: \${desc}\\nURL: \${validatedUrl}\`);
    }
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    showFatalError('roai renderer stopped', JSON.stringify(details, null, 2));
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Show an immediate loading UI so the window always appears right away
  mainWindow.loadURL(
    'data:text/html;charset=utf-8,' +
      encodeURIComponent(
        '<html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0D11;color:#E5E7EB;font-family:Segoe UI,sans-serif"><div style="text-align:center"><h1 style="font-size:28px;margin:0 0 8px;letter-spacing:-0.02em">roai</h1><p style="margin:0;color:#9CA3AF;font-size:14px">Starting local AI workspace...</p></div></body></html>'
      )
  );
  bringWindowToFront();
}

async function boot() {
  log(\`Booting roai v\${app.getVersion()} (electron \${process.versions.electron}, node \${process.versions.node})\`);
  createWindow();
  try {
    const port = await startEmbeddedServer();
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(\`http://127.0.0.1:\${port}\`);
      bringWindowToFront();
    }
  } catch (err) {
    showFatalError('roai failed to start', err && err.stack ? err.stack : String(err));
  }
}

async function shutdownServer() {
  if (serverHandle && typeof serverHandle.close === 'function') {
    try {
      await serverHandle.close();
    } catch {}
    serverHandle = null;
  }
}

process.on('uncaughtException', (err) => {
  showFatalError('roai unexpected error', err && err.stack ? err.stack : String(err));
});

process.on('unhandledRejection', (reason) => {
  showFatalError('roai unhandled rejection', reason && reason.stack ? reason.stack : String(reason));
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  log('Second instance detected; focusing existing window.');
  app.quit();
} else {
  app.on('second-instance', () => {
    log('Focusing existing window from second instance.');
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
      if (serverHandle && serverHandle.port) {
        mainWindow.loadURL(\`http://127.0.0.1:\${serverHandle.port}\`).catch((err) => {
          showFatalError('roai failed to reload UI', String(err));
        });
      }
    }
    bringWindowToFront();
  });

  app.whenReady().then(boot).catch((err) => {
    showFatalError('roai startup error', err && err.stack ? err.stack : String(err));
  });

  app.on('window-all-closed', async () => {
    await shutdownServer();
    app.quit();
  });

  app.on('before-quit', () => {
    shutdownServer();
  });
}
`;

  const builderConfig = `{
  "appId": "com.roai.agent",
  "productName": "roai",
  "asar": false,
  "directories": {
    "output": "release"
  },
  "files": [
    "dist/**/*",
    "dist-server/**/*",
    "electron/**/*",
    "desktop/**/*",
    "server/**/*",
    "src/types.ts",
    "src/utils/**/*",
    "server.ts",
    "package.json",
    "index.html",
    "vite.config.ts",
    "tsconfig.json",
    "metadata.json",
    ".env.example",
    "node_modules/**/*"
  ],
  "extraMetadata": {
    "main": "electron/main.cjs"
  },
  "win": {
    "signAndEditExecutable": false,
    "target": [
      {
        "target": "nsis",
        "arch": ["x64"]
      },
      {
        "target": "portable",
        "arch": ["x64"]
      }
    ]
  },
  "nsis": {
    "artifactName": "roai-Setup-\${version}-\${arch}.\${ext}",
    "oneClick": false,
    "allowToChangeInstallationDirectory": true,
    "createDesktopShortcut": true
  },
  "portable": {
    "artifactName": "roai-Portable-\${version}-\${arch}.\${ext}"
  }
}
`;

  const mcpHostScript = `// Standalone Windows MCP stdio smoke-test for talktoai_bridge.py
import { spawn } from 'node:child_process';

const PYTHON = 'C:\\\\Users\\\\Roxanne\\\\AppData\\\\Local\\\\Programs\\\\Python\\\\Python312\\\\python.exe';
const ARGS = ['C:\\\\Users\\\\Roxanne\\\\Videos\\\\talktoai_bridge.py', '--mcp', '--share'];

const child = spawn(PYTHON, ARGS, { shell: false, stdio: ['pipe', 'pipe', 'inherit'] });

child.stdout.on('data', (chunk) => {
  process.stdout.write('[talktoai] ' + chunk.toString('utf8'));
});

function send(msg) {
  child.stdin.write(JSON.stringify(msg) + '\\n');
}

send({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'roai-host', version: '1.0.0' },
  },
});

setTimeout(() => {
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
}, 1200);
`;

  const startBat = `@echo off
title roai — Local Autonomous MCP Agent (Zero API)
set ROAI_DESKTOP_MODE=1
echo Starting roai local desktop server with ZERO cloud API keys required...
echo Built-in local engine + MCP stdio bridge are enabled automatically.
echo Optional: Run desktop\\install_local_ai.bat to pull a local Ollama model (qwen2.5:3b).
echo.
npm run dev
pause
`;

  const installLocalAiBat = `@echo off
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
`;

  const readme = `# roai — Local Autonomous MCP Desktop Agent (.exe)

Zero-API, local-first autonomous AI desktop agent with continuous multi-step execution, keyless public web search, optional local LLM support (Ollama / LM Studio / llama.cpp), and automatic MCP tool discovery — pre-configured for \`talktoai\`:

\`\`\`
mcp add talktoai -- "C:\\Users\\Roxanne\\AppData\\Local\\Programs\\Python\\Python312\\python.exe" "C:\\Users\\Roxanne\\Videos\\talktoai_bridge.py" "--mcp" "--share"
\`\`\`

**No API keys or cloud AI packages.** Works offline with the built-in local engine right out of the box.

## Build \`roai.exe\` on GitHub Actions (3 Steps)

1. Extract this ZIP and push the folder to a new GitHub repository.
2. Open the **Actions** tab on GitHub — the **Build roai.exe (Windows)** workflow runs automatically (or click **Run workflow**).
3. Download **roai-windows-exe** from the workflow Artifacts (includes both the installer and portable \`roai.exe\`).
   - Tip: Push a version tag (\`git tag v1.0.0 && git push origin v1.0.0\`) to publish \`roai.exe\` directly to **GitHub Releases**.

## Optional: Run a Full Local Neural Model (Ollama / LM Studio)

- **Ollama**: Double-click \`desktop/install_local_ai.bat\` (or run \`ollama pull qwen2.5:3b\`), then open **Local AI** inside \`roai.exe\` and select **Ollama** (\`http://127.0.0.1:11434\`).
- **LM Studio / llama.cpp**: Start the local server on \`http://127.0.0.1:1234/v1\`, then select **LM Studio / llama.cpp** inside **Local AI**.

## Run Locally on Windows Right Now

1. Install Node.js 22+.
2. Run \`npm install\`, then double-click \`desktop/start_roai.bat\`.
   - Sets \`ROAI_DESKTOP_MODE=1\` automatically so \`roai\` spawns \`talktoai_bridge.py --mcp --share\`, discovers its tools, and runs continuously with zero external API keys.

## Test the \`talktoai\` Bridge Directly

\`\`\`bat
node desktop/mcp_host.mjs
\`\`\`
`;

  return [
    {
      path: '.github/workflows/build-windows-exe.yml',
      language: 'yaml',
      description: 'GitHub Actions workflow that compiles roai.exe on windows-latest and uploads it to Artifacts & Releases.',
      content: workflowYml,
    },
    {
      path: 'electron/main.cjs',
      language: 'javascript',
      description: 'Electron desktop shell launching the local roai server with ROAI_DESKTOP_MODE=1 for live MCP stdio.',
      content: electronMain,
    },
    {
      path: 'electron/builder.json',
      language: 'json',
      description: 'electron-builder configuration outputting both NSIS installer and portable roai.exe.',
      content: builderConfig,
    },
    {
      path: 'desktop/mcp_host.mjs',
      language: 'javascript',
      description: 'Standalone Node.js tester verifying JSON-RPC tools/list against your talktoai_bridge.py MCP server.',
      content: mcpHostScript,
    },
    {
      path: 'desktop/install_local_ai.bat',
      language: 'batch',
      description: 'One-click Windows helper to download and run a real local Ollama model (qwen2.5:3b) with zero APIs.',
      content: installLocalAiBat,
    },
    {
      path: 'desktop/start_roai.bat',
      language: 'batch',
      description: 'One-click Windows launcher enabling native stdio MCP bridge mode.',
      content: startBat,
    },
    {
      path: 'README.md',
      language: 'markdown',
      description: 'Step-by-step instructions to build roai.exe on GitHub and connect talktoai locally.',
      content: readme,
    },
  ];
}

const WORKSPACE_ALLOWLIST_FILES = [
  'package.json',
  'index.html',
  'vite.config.ts',
  'tsconfig.json',
  'metadata.json',
  '.env.example',
  'server.ts',
];

const WORKSPACE_ALLOWLIST_DIRS = ['src', 'server'];

function addDirectorySafe(zip: JSZip, rootDir: string, relativeDir: string) {
  const fullDir = path.resolve(rootDir, relativeDir);
  if (!fullDir.startsWith(rootDir + path.sep) || !fs.existsSync(fullDir)) return;

  const entries = fs.readdirSync(fullDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name.endsWith('.test.ts')) {
      continue;
    }
    const relPath = path.posix.join(relativeDir.replace(/\\/g, '/'), entry.name);
    const absPath = path.resolve(rootDir, relPath);
    if (!absPath.startsWith(rootDir + path.sep)) continue;

    if (entry.isDirectory()) {
      addDirectorySafe(zip, rootDir, relPath);
    } else if (entry.isFile()) {
      zip.file(relPath, fs.readFileSync(absPath));
    }
  }
}

export async function createRoaiGitHubZip(workspaceRoot: string): Promise<Buffer> {
  const resolvedRoot = path.resolve(workspaceRoot);
  const zip = new JSZip();

  for (const file of WORKSPACE_ALLOWLIST_FILES) {
    const abs = path.resolve(resolvedRoot, file);
    if (abs.startsWith(resolvedRoot + path.sep) && fs.existsSync(abs)) {
      zip.file(file, fs.readFileSync(abs));
    }
  }

  for (const dir of WORKSPACE_ALLOWLIST_DIRS) {
    addDirectorySafe(zip, resolvedRoot, dir);
  }

  for (const bundleFile of getDesktopBundleFiles()) {
    zip.file(bundleFile.path, bundleFile.content);
  }

  zip.file(
    '.gitignore',
    'node_modules/\ndist/\ndist-server/\nrelease/\n.env\n.env.local\n.playwright-cli/\n*.log\n'
  );

  return await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
