const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');

let serverProcess = null;
let mainWindow = null;
let serverLogs = [];
const PORT = 3000;
const APP_URL = `http://127.0.0.1:${PORT}`;

function appendLog(chunk) {
  const text = chunk.toString('utf8');
  serverLogs.push(text);
  if (serverLogs.length > 60) serverLogs.shift();
}

function loadLocalEnv() {
  const envPath = path.join(process.resourcesPath, '.env');
  const fallbackEnvPath = path.join(app.getAppPath(), '.env');
  const target = fs.existsSync(envPath) ? envPath : fs.existsSync(fallbackEnvPath) ? fallbackEnvPath : null;
  if (!target) return {};
  const vars = {};
  for (const line of fs.readFileSync(target, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) {
      vars[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return vars;
}

function startLocalServer() {
  const appRoot = app.getAppPath();
  const bundledEntry = path.join(appRoot, 'dist-server', 'server.mjs');
  const sourceEntry = path.join(appRoot, 'server.ts');
  const serverArgs = fs.existsSync(bundledEntry)
    ? [bundledEntry]
    : ['--import', 'tsx', sourceEntry];
  const fileEnv = loadLocalEnv();

  serverProcess = spawn(process.execPath, serverArgs, {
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

  serverProcess.stdout.on('data', (d) => {
    appendLog(d);
    process.stdout.write(d);
  });
  serverProcess.stderr.on('data', (d) => {
    appendLog(d);
    process.stderr.write(d);
  });
  serverProcess.on('error', (err) => {
    appendLog(`[spawn error] ${err.message}\n`);
  });
}

async function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${APP_URL}/api/health`);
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

  const ready = await waitForServer();
  if (ready) {
    await mainWindow.loadURL(APP_URL);
  } else {
    const escaped = serverLogs.join('').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    await mainWindow.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(
          `<html><body style="background:#0B0D11;color:#E5E7EB;font-family:sans-serif;padding:32px"><h2>roai local server failed to start</h2><p>Port ${PORT} may already be in use or the server exited early.</p><pre style="background:#11151C;padding:16px;border-radius:8px;overflow:auto">${escaped || 'No logs captured.'}</pre></body></html>`
        )
    );
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    startLocalServer();
    createWindow();
  });

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('window-all-closed', () => {
    if (serverProcess) serverProcess.kill();
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    if (serverProcess) serverProcess.kill();
  });
}
