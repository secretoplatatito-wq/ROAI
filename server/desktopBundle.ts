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
          cache: 'npm'

      - name: Install dependencies
        run: npm ci || npm install

      - name: Install Electron & electron-builder
        run: npm install --save-dev electron electron-builder

      - name: Build roai web UI
        run: npm run build

      - name: Package roai.exe (NSIS + Portable)
        env:
          CSC_IDENTITY_AUTO_DISCOVERY: false
        run: npx electron-builder --win nsis portable --config electron/builder.json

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

  const electronMain = `const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');

let serverProcess = null;
let mainWindow = null;
const PORT = 3000;
const APP_URL = \`http://127.0.0.1:\${PORT}\`;

function loadLocalEnv() {
  const envPath = path.join(process.resourcesPath, '.env');
  const fallbackEnvPath = path.join(app.getAppPath(), '.env');
  const target = fs.existsSync(envPath) ? envPath : fs.existsSync(fallbackEnvPath) ? fallbackEnvPath : null;
  if (!target) return {};
  const vars = {};
  for (const line of fs.readFileSync(target, 'utf8').split(/\\r?\\n/)) {
    const match = line.match(/^\\s*([A-Z0-9_]+)\\s*=\\s*(.*)\\s*$/);
    if (match) {
      vars[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return vars;
}

function startLocalServer() {
  const appRoot = app.getAppPath();
  const serverEntry = path.join(appRoot, 'server.ts');
  const fileEnv = loadLocalEnv();

  serverProcess = spawn(process.execPath, ['--import', 'tsx', serverEntry], {
    cwd: appRoot,
    shell: false,
    env: {
      ...process.env,
      ...fileEnv,
      NODE_ENV: 'production',
      ROAI_DESKTOP_MODE: '1',
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(PORT),
    },
    stdio: 'pipe',
  });

  serverProcess.stdout.on('data', (d) => process.stdout.write(d));
  serverProcess.stderr.on('data', (d) => process.stderr.write(d));
}

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(\`\${APP_URL}/api/health\`);
      if (res.ok) return true;
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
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

  await waitForServer();
  await mainWindow.loadURL(APP_URL);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    startLocalServer();
    createWindow();
  });

  app.on('window-all-closed', () => {
    if (serverProcess) serverProcess.kill();
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    if (serverProcess) serverProcess.kill();
  });
}
`;

  const builderConfig = `{
  "appId": "com.roai.agent",
  "productName": "roai",
  "directories": {
    "output": "release"
  },
  "files": [
    "dist/**/*",
    "electron/**/*",
    "server/**/*",
    "src/types.ts",
    "src/utils/**/*",
    "server.ts",
    "package.json",
    "node_modules/**/*"
  ],
  "extraMetadata": {
    "main": "electron/main.cjs"
  },
  "win": {
    "target": [
      {
        "target": "nsis",
        "arch": ["x64"]
      },
      {
        "target": "portable",
        "arch": ["x64"]
      }
    ],
    "artifactName": "roai-\${version}-\${arch}.\${ext}"
  },
  "nsis": {
    "oneClick": false,
    "allowToChangeInstallationDirectory": true,
    "createDesktopShortcut": true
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
echo Optional: Run Ollama locally (ollama run qwen2.5:3b) for local LLM chat.
echo.
npm run dev
pause
`;

  const readme = `# roai — Local Autonomous MCP Desktop Agent (.exe)

Zero-API, local-first autonomous AI desktop agent with continuous multi-step execution, keyless public web search, optional local LLM support (Ollama / LM Studio / llama.cpp), and automatic MCP tool discovery — pre-configured for \`talktoai\`:

\`\`\`
mcp add talktoai -- "C:\\Users\\Roxanne\\AppData\\Local\\Programs\\Python\\Python312\\python.exe" "C:\\Users\\Roxanne\\Videos\\talktoai_bridge.py" "--mcp" "--share"
\`\`\`

**No API keys required.** Works offline with the built-in local engine right out of the box.

## Build \`roai.exe\` on GitHub Actions (3 Steps)

1. Extract this ZIP and push the folder to a new GitHub repository.
2. Open the **Actions** tab on GitHub — the **Build roai.exe (Windows)** workflow runs automatically (or click **Run workflow**).
3. Download **roai-windows-exe** from the workflow Artifacts (includes both the installer and portable \`roai.exe\`).
   - Tip: Push a version tag (\`git tag v1.0.0 && git push origin v1.0.0\`) to publish \`roai.exe\` directly to **GitHub Releases**.

## Optional: Connect Your Own Local LLM (Ollama / LM Studio)

- **Ollama**: Install Ollama on Windows, run \`ollama pull qwen2.5:3b\`, then open **Local AI** inside \`roai.exe\` and select **Ollama** (\`http://127.0.0.1:11434\`).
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
    'node_modules/\ndist/\nrelease/\n.env\n.env.local\n.playwright-cli/\n*.log\n'
  );

  return await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
