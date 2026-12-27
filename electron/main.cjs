const { app, BrowserWindow, shell, dialog } = require('electron');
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
  const line = `[${new Date().toISOString()}] ${message}\n`;
  try {
    process.stdout.write(line);
  } catch {}
  try {
    fs.appendFileSync(getLogFile(), line, 'utf8');
  } catch {}
}

function showFatalError(title, detail) {
  log(`FATAL: ${title} - ${detail}`);
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const escaped = String(detail).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      mainWindow.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent(
            `<html><body style="background:#0B0D11;color:#E5E7EB;font-family:Segoe UI,sans-serif;padding:32px;margin:0"><h2 style="margin-top:0;color:#F87171">${title}</h2><p style="color:#9CA3AF">Log saved to: ${getLogFile()}</p><pre style="background:#11151C;border:1px solid #1F2937;padding:16px;border-radius:8px;overflow:auto;white-space:pre-wrap">${escaped}</pre></body></html>`
          )
      );
      bringWindowToFront();
      return;
    }
  } catch {}
  try {
    dialog.showErrorBox(title, `${detail}\n\nLog: ${getLogFile()}`);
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
  for (const line of fs.readFileSync(target, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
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
  log(`Loading server bundle: ${bundledCjs} (exists=${fs.existsSync(bundledCjs)})`);
  if (!fs.existsSync(bundledCjs)) {
    throw new Error(`Missing server bundle at ${bundledCjs}`);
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
  log(`Embedded server ready on http://127.0.0.1:${serverHandle.port}`);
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
    log(`did-fail-load: ${code} ${desc} (${validatedUrl})`);
    if (code !== -3) {
      showFatalError('roai UI failed to load', `Error ${code}: ${desc}\nURL: ${validatedUrl}`);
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
  log(`Booting roai v${app.getVersion()} (electron ${process.versions.electron}, node ${process.versions.node})`);
  createWindow();
  try {
    const port = await startEmbeddedServer();
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(`http://127.0.0.1:${port}`);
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
        mainWindow.loadURL(`http://127.0.0.1:${serverHandle.port}`).catch((err) => {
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
