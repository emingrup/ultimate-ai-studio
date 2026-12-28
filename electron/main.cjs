const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  shell,
  clipboard,
  safeStorage,
  session,
  dialog,
  Menu,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const APP_NAME = 'Ultimate AI Studio';
const STUDIO_ORIGIN = 'https://aistudio.google.com';
const STUDIO_HOME = `${STUDIO_ORIGIN}/apps`;
const API_ROOT = 'https://api.github.com';
const isMac = process.platform === 'darwin';

let mainWindow = null;
let studioView = null;
let studioAttached = false;
let studioBounds = { x: 0, y: 0, width: 0, height: 0 };

/* ------------------------------------------------------------------ */
/* Local storage helpers                                               */
/* ------------------------------------------------------------------ */

const userDataDir = () => app.getPath('userData');
const authFile = () => path.join(userDataDir(), 'auth.json');
const projectsFile = () => path.join(userDataDir(), 'projects.json');
const workspaceRoot = () => path.join(userDataDir(), 'workspace');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function saveToken(token) {
  let payload;
  if (safeStorage.isEncryptionAvailable()) {
    payload = { enc: true, value: safeStorage.encryptString(token).toString('base64') };
  } else {
    payload = { enc: false, value: token };
  }
  writeJson(authFile(), payload);
}

function loadToken() {
  const data = readJson(authFile(), null);
  if (data && typeof data.value === 'string' && data.value) {
    if (data.enc) {
      try {
        return safeStorage.decryptString(Buffer.from(data.value, 'base64'));
      } catch {
        return '';
      }
    }
    return data.value;
  }
  return process.env.GITHUB_TOKEN || '';
}

function clearToken() {
  try {
    fs.unlinkSync(authFile());
  } catch {
    // Nothing to remove
  }
}

/* ------------------------------------------------------------------ */
/* GitHub REST API                                                     */
/* ------------------------------------------------------------------ */

function scopeHint(status, message) {
  if (status === 401) return 'GitHub jetonu geçersiz veya süresi dolmuş. Yeniden giriş yapın.';
  if (status === 403 && /rate limit/i.test(message)) return 'GitHub istek sınırı aşıldı. Bir süre sonra tekrar deneyin.';
  if (status === 403 || status === 404) {
    return 'Yetki yok. Jeton kapsamlarında repo, workflow ve silme için delete_repo olmalı.';
  }
  if (status === 422) return message || 'GitHub veriyi kabul etmedi.';
  return message || `GitHub isteği başarısız (HTTP ${status}).`;
}

async function ghRequest(token, method, apiPath, body, accept) {
  const headers = {
    Accept: accept || 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Ultimate-AI-Studio',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`${API_ROOT}${apiPath}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    return { ok: false, status: 0, error: `Ağ hatası: ${err.message}` };
  }

  const scopes = res.headers.get('x-oauth-scopes') || '';
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const message = (data && data.message) || res.statusText || 'Bilinmeyen hata';
    return { ok: false, status: res.status, error: scopeHint(res.status, message), scopes };
  }
  return { ok: true, status: res.status, data, scopes };
}

function mapRepo(r) {
  return {
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: r.owner ? r.owner.login : '',
    ownerAvatar: r.owner ? r.owner.avatar_url : '',
    description: r.description || '',
    private: Boolean(r.private),
    visibility: r.visibility || (r.private ? 'private' : 'public'),
    htmlUrl: r.html_url,
    cloneUrl: r.clone_url,
    defaultBranch: r.default_branch || 'main',
    language: r.language || '',
    stars: r.stargazers_count || 0,
    forks: r.forks_count || 0,
    updatedAt: r.updated_at || '',
    pushedAt: r.pushed_at || '',
    fork: Boolean(r.fork),
    archived: Boolean(r.archived),
    homepage: r.homepage || '',
    topics: Array.isArray(r.topics) ? r.topics : [],
    sizeKb: r.size || 0,
    permissions: r.permissions || null,
  };
}

async function fetchUser(token) {
  const res = await ghRequest(token, 'GET', '/user');
  if (!res.ok) return { ok: false, error: res.error, status: res.status };
  return {
    ok: true,
    scopes: res.scopes,
    user: {
      login: res.data.login,
      name: res.data.name || res.data.login,
      avatarUrl: res.data.avatar_url,
      htmlUrl: res.data.html_url,
    },
  };
}

async function listAllRepos(token) {
  const all = [];
  for (let page = 1; page <= 10; page += 1) {
    const res = await ghRequest(
      token,
      'GET',
      `/user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=100&page=${page}`
    );
    if (!res.ok) return { ok: false, error: res.error, status: res.status };
    const batch = Array.isArray(res.data) ? res.data : [];
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return { ok: true, repos: all.map(mapRepo) };
}

/* ------------------------------------------------------------------ */
/* Repo import + mix clone                                             */
/* ------------------------------------------------------------------ */

function safeDirName(fullName) {
  return String(fullName).replace(/[^a-zA-Z0-9._-]+/g, '__');
}

function gitAuthEnv(token) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  if (token) {
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
    env.GIT_CONFIG_COUNT = '1';
    env.GIT_CONFIG_KEY_0 = 'http.https://github.com/.extraheader';
    env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: Basic ${basic}`;
  }
  return env;
}

async function runGit(args, env, cwd) {
  return execFileAsync('git', args, { env, cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
}

async function createRepoZip(dir, fullName, branch) {
  const out = path.join(workspaceRoot(), `${safeDirName(fullName)}-${safeDirName(branch)}.zip`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    fs.unlinkSync(out);
  } catch {
    // Eski zip yok
  }
  // git archive, çalışma ağacının tamamını git geçmişi olmadan zip yapar.
  await runGit(['-C', dir, 'archive', '--format=zip', '--output', out, 'HEAD'], gitAuthEnv(''));
  return fs.existsSync(out) ? out : '';
}

async function cloneOrUpdateRepo(repo, branch, token) {
  const fullName = repo.fullName || `${repo.owner}/${repo.name}`;
  const dir = path.join(workspaceRoot(), safeDirName(fullName));
  const useBranch = (branch || repo.defaultBranch || 'main').trim();
  const cloneUrl = `https://github.com/${fullName}.git`;
  const env = gitAuthEnv(token);

  const hasGitDir = fs.existsSync(path.join(dir, '.git'));
  if (hasGitDir) {
    await runGit(['-C', dir, 'fetch', '--depth', '1', 'origin', useBranch], env);
    await runGit(['-C', dir, 'checkout', '-B', useBranch, 'FETCH_HEAD'], env);
    return { dir, branch: useBranch, updated: true };
  }

  fs.mkdirSync(path.dirname(dir), { recursive: true });
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  await runGit(['clone', '--depth', '1', '--branch', useBranch, cloneUrl, dir], env);
  return { dir, branch: useBranch, updated: false };
}

const MIX_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  'release',
  'coverage',
  '.next',
  '.nuxt',
  '.output',
  '.venv',
  'venv',
  '__pycache__',
  '.gradle',
  '.idea',
  '.vscode',
  'vendor',
  'Pods',
  '.cache',
]);

const MIX_SKIP_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'tiff', 'svgz',
  'mp4', 'mov', 'mkv', 'webm', 'avi', 'mp3', 'wav', 'flac', 'ogg', 'm4a',
  'zip', 'gz', 'tgz', 'rar', '7z', 'tar', 'jar', 'apk', 'aab', 'appimage', 'exe', 'dll', 'so', 'dylib',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'pdf', 'psd', 'ai', 'sketch', 'fig',
  'lock', 'map', 'min.js', 'min.css',
]);

const MIX_MAX_FILE_BYTES = 160 * 1024;
const MIX_MAX_TOTAL_BYTES = 180 * 1024;
const MIX_MAX_FILES = 140;

function langFor(file) {
  const ext = file.split('.').pop().toLowerCase();
  const map = {
    ts: 'ts', tsx: 'tsx', js: 'js', jsx: 'jsx', mjs: 'js', cjs: 'js',
    json: 'json', md: 'md', html: 'html', css: 'css', scss: 'scss',
    py: 'python', kt: 'kotlin', java: 'java', gradle: 'groovy', kts: 'kotlin',
    go: 'go', rs: 'rust', rb: 'ruby', php: 'php', cs: 'csharp', cpp: 'cpp', c: 'c', h: 'c',
    sh: 'bash', yml: 'yaml', yaml: 'yaml', xml: 'xml', sql: 'sql', vue: 'vue', svelte: 'svelte',
    swift: 'swift', dart: 'dart', toml: 'toml', env: 'bash', txt: 'text',
  };
  return map[ext] || 'text';
}

function collectRepoFiles(root) {
  const files = [];
  let total = 0;

  function walk(dir, rel) {
    if (files.length >= MIX_MAX_FILES || total >= MIX_MAX_TOTAL_BYTES) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= MIX_MAX_FILES || total >= MIX_MAX_TOTAL_BYTES) return;
      if (entry.name.startsWith('.git') || entry.name === '.DS_Store') continue;
      const full = path.join(dir, entry.name);
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (MIX_SKIP_DIRS.has(entry.name)) continue;
        walk(full, relPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      const ext = lower.includes('.') ? lower.split('.').pop() : '';
      if (MIX_SKIP_EXTS.has(ext)) continue;
      let stat;
      try {
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      if (stat.size === 0 || stat.size > MIX_MAX_FILE_BYTES) continue;
      let buf;
      try {
        buf = fs.readFileSync(full);
      } catch {
        continue;
      }
      if (buf.includes(0)) continue; // binary
      const content = buf.toString('utf8');
      if (total + content.length > MIX_MAX_TOTAL_BYTES) continue;
      total += content.length;
      files.push({ path: relPath, content });
    }
  }

  walk(root, '');
  return files;
}

function buildMixDocument(repo, branch, dir, files) {
  const fullName = repo.fullName || `${repo.owner}/${repo.name}`;
  const cloneUrl = `https://github.com/${fullName}.git`;
  const tree = files.map((f) => `- ${f.path}`).join('\n');
  const body = files
    .map((f) => {
      const lang = langFor(f.path);
      return `### ${f.path}\n\n\`\`\`${lang}\n${f.content.replace(/```/g, '``\\`')}\n\`\`\``;
    })
    .join('\n\n');

  return [
    '# Ultimate AI Studio — Mix bağlamı',
    '',
    `Repo: ${fullName}`,
    `Şube: ${branch}`,
    `GitHub: ${repo.htmlUrl || cloneUrl}`,
    `Klon: ${cloneUrl}`,
    `Yerel klasör: ${dir}`,
    `Dosya sayısı: ${files.length}`,
    '',
    'Görev: Aşağıdaki dosyaları tek bir bağlam olarak kullan. Bu projeyi Google AI Studio Build içinde yeni bir uygulama olarak kur ve çalıştır.',
    'Kod tabanını koru. Gerekli düzeltmeleri yap. Sonuçta çalışan bir uygulama üret.',
    '',
    '## Dosya ağacı',
    '',
    tree || '(dosya yok)',
    '',
    '## Dosyalar',
    '',
    body || '(içerik yok)',
    '',
  ].join('\n');
}

function listProjects() {
  const list = readJson(projectsFile(), []);
  return Array.isArray(list) ? list : [];
}

function saveProjects(list) {
  writeJson(projectsFile(), list);
}

/* ------------------------------------------------------------------ */
/* Google AI Studio WebContentsView                                    */
/* ------------------------------------------------------------------ */

function isStudioUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname === 'aistudio.google.com';
  } catch {
    return false;
  }
}

// AI Studio'nun GitHub/Google yetkilendirmesi bir popup penceresinde tamamlanır.
// Bu pencereler gömülü oturumu (partition) paylaşmalı; dış tarayıcıya atılırsa
// OAuth geri dönüşü uygulamaya ulaşmaz ve "caller does not have permission" oluşur.
const AUTH_POPUP_HOSTS = new Set(['github.com', 'ai.studio', 'gist.github.com']);
const AUTH_POPUP_SUFFIXES = [
  '.google.com',
  '.googleapis.com',
  '.gstatic.com',
  '.github.com',
  '.githubusercontent.com',
];

function isAuthPopupUrl(url) {
  if (url === 'about:blank') return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (AUTH_POPUP_HOSTS.has(host)) return true;
    return AUTH_POPUP_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

function authPopupWindowOptions() {
  return {
    width: 560,
    height: 760,
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
    modal: false,
    autoHideMenuBar: true,
    backgroundColor: '#0b0b0f',
    title: 'GitHub / Google bağlantısı',
    webPreferences: {
      partition: 'persist:google-aistudio',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };
}

function attachPopupHandler(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isAuthPopupUrl(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: authPopupWindowOptions() };
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
}

function ensureStudioView() {
  if (studioView && !studioView.webContents.isDestroyed()) return studioView;

  const studioSession = session.fromPartition('persist:google-aistudio');
  studioSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const origin = details && details.requestingUrl ? details.requestingUrl : '';
    const allowedOrigin = !origin || origin.startsWith(STUDIO_ORIGIN) || origin.startsWith('https://accounts.google.com');
    if (!allowedOrigin) {
      callback(false);
      return;
    }
    const allowed = new Set(['clipboard-read', 'clipboard-sanitized-write', 'media', 'fullscreen', 'notifications']);
    callback(allowed.has(permission));
  });

  studioView = new WebContentsView({
    webPreferences: {
      partition: 'persist:google-aistudio',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  studioView.setBackgroundColor('#0b0b0f');
  attachPopupHandler(studioView.webContents);
  studioView.webContents.on('did-create-window', (child) => {
    child.setMenuBarVisibility(false);
    attachPopupHandler(child.webContents);
  });

  const emitNav = () => {
    if (!mainWindow || mainWindow.isDestroyed() || !studioView || studioView.webContents.isDestroyed()) return;
    mainWindow.webContents.send('studio:nav', {
      url: studioView.webContents.getURL(),
      title: studioView.webContents.getTitle(),
      canGoBack: studioView.webContents.navigationHistory.canGoBack(),
    });
  };
  studioView.webContents.on('did-navigate', emitNav);
  studioView.webContents.on('did-navigate-in-page', emitNav);
  studioView.webContents.on('page-title-updated', emitNav);

  return studioView;
}

function attachStudioView() {
  if (!mainWindow || studioAttached) return;
  const view = ensureStudioView();
  mainWindow.contentView.addChildView(view);
  studioAttached = true;
  view.setBounds(studioBounds);
}

function detachStudioView() {
  if (!mainWindow || !studioAttached || !studioView) return;
  try {
    mainWindow.contentView.removeChildView(studioView);
  } catch {
    // View already detached
  }
  studioAttached = false;
}

function normalizeBounds(bounds) {
  const b = bounds || {};
  return {
    x: Math.max(0, Math.round(Number(b.x) || 0)),
    y: Math.max(0, Math.round(Number(b.y) || 0)),
    width: Math.max(1, Math.round(Number(b.width) || 1)),
    height: Math.max(1, Math.round(Number(b.height) || 1)),
  };
}

/* ------------------------------------------------------------------ */
/* Window                                                              */
/* ------------------------------------------------------------------ */

function createWindow() {
  const windowOptions = {
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 620,
    title: APP_NAME,
    backgroundColor: '#0b0b0f',
    show: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };

  if (isMac) {
    windowOptions.titleBarStyle = 'hiddenInset';
    windowOptions.vibrancy = 'sidebar';
    windowOptions.visualEffectState = 'active';
    windowOptions.trafficLightPosition = { x: 18, y: 18 };
  } else {
    windowOptions.frame = false;
  }

  mainWindow = new BrowserWindow(windowOptions);

  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    const localFile = path.join(__dirname, '..', 'dist', 'index.html');
    if (url.startsWith('file://') && url.includes('dist/index.html')) return;
    if (devUrl && url.startsWith(devUrl)) return;
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (url.startsWith('https://') || url.startsWith('http://')) void shell.openExternal(url);
    }
    void localFile;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('resize', () => {
    if (studioAttached && studioView) studioView.setBounds(studioBounds);
  });

  mainWindow.on('closed', () => {
    detachStudioView();
    studioView = null;
    mainWindow = null;
  });
}

/* ------------------------------------------------------------------ */
/* IPC handlers                                                        */
/* ------------------------------------------------------------------ */

function registerIpc() {
  ipcMain.handle('github:status', async () => {
    const token = loadToken();
    if (!token) return { ok: true, authenticated: false };
    const info = await fetchUser(token);
    if (!info.ok) {
      // Kayıtlı jeton artık geçersizse temizle ki kullanıcı yeni jeton girebilsin.
      if (readJson(authFile(), null) && info.status === 401) clearToken();
      return { ok: true, authenticated: false, error: info.error };
    }
    return {
      ok: true,
      authenticated: true,
      user: info.user,
      scopes: info.scopes,
      source: readJson(authFile(), null) ? 'saved' : 'env',
    };
  });

  ipcMain.handle('github:login', async (_event, token) => {
    const clean = typeof token === 'string' ? token.trim() : '';
    if (!clean) return { ok: false, authenticated: false, error: 'Jeton boş olamaz.' };
    try {
      const info = await fetchUser(clean);
      if (!info.ok) return { ok: false, authenticated: false, error: info.error || 'GitHub jetonu doğrulanamadı.' };
      saveToken(clean);
      return { ok: true, authenticated: true, user: info.user, scopes: info.scopes, source: 'saved' };
    } catch (err) {
      const detail = err && err.message ? err.message : String(err);
      return { ok: false, authenticated: false, error: `Giriş yapılamadı: ${detail}` };
    }
  });

  ipcMain.handle('github:logout', async () => {
    clearToken();
    return { ok: true };
  });

  ipcMain.handle('github:list-repos', async () => {
    const token = loadToken();
    if (!token) return { ok: false, error: 'Önce GitHub ile giriş yapın.' };
    return listAllRepos(token);
  });

  ipcMain.handle('github:branches', async (_event, owner, repo) => {
    const token = loadToken();
    if (!token) return { ok: false, error: 'Önce GitHub ile giriş yapın.' };
    const res = await ghRequest(token, 'GET', `/repos/${owner}/${repo}/branches?per_page=100`);
    if (!res.ok) return { ok: false, error: res.error };
    const branches = (Array.isArray(res.data) ? res.data : []).map((b) => b.name);
    return { ok: true, branches };
  });

  ipcMain.handle('github:create-repo', async (_event, payload) => {
    const token = loadToken();
    if (!token) return { ok: false, error: 'Önce GitHub ile giriş yapın.' };
    const name = String(payload && payload.name ? payload.name : '').trim();
    if (!name) return { ok: false, error: 'Repo adı gerekli.' };
    const body = {
      name,
      description: String(payload.description || ''),
      private: Boolean(payload.private),
      auto_init: Boolean(payload.autoInit),
    };
    const res = await ghRequest(token, 'POST', '/user/repos', body);
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, repo: mapRepo(res.data) };
  });

  ipcMain.handle('github:update-repo', async (_event, owner, repo, patch) => {
    const token = loadToken();
    if (!token) return { ok: false, error: 'Önce GitHub ile giriş yapın.' };
    const body = {};
    if (patch && typeof patch.name === 'string' && patch.name.trim()) body.name = patch.name.trim();
    if (patch && typeof patch.description === 'string') body.description = patch.description;
    if (patch && typeof patch.homepage === 'string') body.homepage = patch.homepage;
    if (patch && typeof patch.private === 'boolean') body.private = patch.private;
    if (patch && typeof patch.archived === 'boolean') body.archived = patch.archived;
    if (patch && Array.isArray(patch.topics)) body.topics = patch.topics.slice(0, 20);
    if (Object.keys(body).length === 0) return { ok: false, error: 'Değişiklik yok.' };
    const res = await ghRequest(token, 'PATCH', `/repos/${owner}/${repo}`, body);
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, repo: mapRepo(res.data) };
  });

  ipcMain.handle('github:delete-repo', async (_event, owner, repo) => {
    const token = loadToken();
    if (!token) return { ok: false, error: 'Önce GitHub ile giriş yapın.' };
    const res = await ghRequest(token, 'DELETE', `/repos/${owner}/${repo}`);
    if (!res.ok) {
      let error = res.error;
      if (res.status === 403) {
        error = 'Repo silinemedi. Jetonun delete_repo kapsamı olmalı.';
      }
      return { ok: false, error };
    }
    return { ok: true };
  });

  ipcMain.handle('projects:list', async () => ({ ok: true, projects: listProjects() }));

  ipcMain.handle('projects:import', async (_event, payload) => {
    const repo = payload && payload.repo;
    if (!repo || !repo.fullName) return { ok: false, error: 'Repo seçilmedi.' };
    const mode = payload.mode === 'mix' ? 'mix' : 'import';
    const branch = String(payload.branch || repo.defaultBranch || 'main').trim();
    const token = loadToken();

    let cloned;
    try {
      cloned = await cloneOrUpdateRepo(repo, branch, token);
    } catch (err) {
      const raw = err && err.stderr ? String(err.stderr) : String((err && err.message) || err);
      const short = raw.split('\n').filter(Boolean).slice(-2).join(' ');
      return { ok: false, error: `Repo klonlanamadı. git kurulu mu? ${short}` };
    }

    let mixText = '';
    let mixFile = '';
    let zipFile = '';
    if (mode === 'mix') {
      const files = collectRepoFiles(cloned.dir);
      mixText = buildMixDocument(repo, cloned.branch, cloned.dir, files);
      mixFile = path.join(cloned.dir, 'MIX.md');
      fs.writeFileSync(mixFile, mixText, 'utf8');
      clipboard.writeText(mixText);
    } else {
      clipboard.writeText(repo.htmlUrl || `https://github.com/${repo.fullName}`);
      try {
        zipFile = await createRepoZip(cloned.dir, repo.fullName, cloned.branch);
      } catch {
        zipFile = ''; // ZIP oluşmazsa bağlantı ile içe aktarma yine denenebilir
      }
    }

    const projects = listProjects();
    const id = `${repo.fullName}:${mode}`;
    const record = {
      id,
      repoFullName: repo.fullName,
      name: repo.name,
      mode,
      branch: cloned.branch,
      path: cloned.dir,
      htmlUrl: repo.htmlUrl || `https://github.com/${repo.fullName}`,
      cloneUrl: repo.cloneUrl || `https://github.com/${repo.fullName}.git`,
      createdAt: new Date().toISOString(),
    };
    const next = [record, ...projects.filter((p) => p.id !== id)];
    saveProjects(next);

    return {
      ok: true,
      project: record,
      mixFile,
      zipFile,
      mixPreview: mixText ? mixText.slice(0, 1800) : '',
      copied: true,
      steps: mode === 'mix' ? [
        'Repo yerel klasöre klonlandı.',
        'Dosyalar MIX.md içinde tek bağlama dönüştürüldü.',
        'Bağlam panoya kopyalandı.',
        'AI Studio Build sayfası açılıyor. Yeni uygulama açıp bağlamı yapıştırın.',
      ] : [
        'Repo yerel klasöre klonlandı ve ZIP dosyası hazırlandı.',
        'AI Studio Build sayfasında yazı kutusunun solundaki + (Add files) düğmesine basın.',
        'Menüde Import from GitHub varsa repo bağlantısını yapıştırın.',
        'Import from GitHub görünmüyorsa Upload files / Dosya yükle seçip hazır ZIP dosyasını seçin.',
      ],
    };
  });

  ipcMain.handle('projects:remove', async (_event, id, deleteFiles) => {
    const projects = listProjects();
    const target = projects.find((p) => p.id === id);
    if (!target) return { ok: false, error: 'Proje kaydı bulunamadı.' };
    saveProjects(projects.filter((p) => p.id !== id));
    if (deleteFiles && target.path && target.path.startsWith(workspaceRoot())) {
      try {
        fs.rmSync(target.path, { recursive: true, force: true });
      } catch {
        // Keep record removed even when folder cleanup fails
      }
    }
    return { ok: true };
  });

  ipcMain.handle('projects:open-folder', async (_event, id) => {
    const target = listProjects().find((p) => p.id === id);
    if (!target) return { ok: false, error: 'Proje kaydı bulunamadı.' };
    if (!fs.existsSync(target.path)) return { ok: false, error: 'Klasör bulunamadı.' };
    const err = await shell.openPath(target.path);
    return err ? { ok: false, error: err } : { ok: true };
  });

  ipcMain.handle('studio:show', async (_event, url) => {
    if (!mainWindow) return { ok: false, error: 'Pencere yok.' };
    const view = ensureStudioView();
    const target = isStudioUrl(url) ? url : STUDIO_HOME;
    // Görünümü hemen bağla; sayfa yüklemesini beklemek paneli kilitler.
    attachStudioView();
    if (!view.webContents.getURL()) {
      void view.webContents.loadURL(target).catch(() => {});
    } else if (url && isStudioUrl(url) && view.webContents.getURL() !== url) {
      void view.webContents.loadURL(target).catch(() => {});
    }
    return { ok: true };
  });

  ipcMain.handle('studio:hide', async () => {
    detachStudioView();
    return { ok: true };
  });

  ipcMain.handle('studio:set-bounds', async (_event, bounds) => {
    studioBounds = normalizeBounds(bounds);
    if (studioView && studioAttached) studioView.setBounds(studioBounds);
    return { ok: true };
  });

  ipcMain.handle('studio:navigate', async (_event, url) => {
    const view = ensureStudioView();
    const target = isStudioUrl(url) ? url : STUDIO_HOME;
    attachStudioView();
    void view.webContents.loadURL(target).catch(() => {});
    return { ok: true };
  });

  ipcMain.handle('studio:reset-session', async () => {
    const view = ensureStudioView();
    // AI Studio oturumunu temizle: Google ve GitHub bağlantısı sıfırlanır, yeniden giriş gerekir.
    try {
      await view.webContents.session.clearStorageData();
      await view.webContents.session.clearCache();
    } catch {
      // Temizlik başarısız olsa da sayfayı yeniden yükle
    }
    attachStudioView();
    void view.webContents.loadURL(STUDIO_HOME).catch(() => {});
    return { ok: true };
  });

  ipcMain.handle('studio:back', async () => {
    if (studioView && studioView.webContents.navigationHistory.canGoBack()) {
      studioView.webContents.navigationHistory.goBack();
    }
    return { ok: true };
  });

  ipcMain.handle('studio:reload', async () => {
    if (studioView) studioView.webContents.reload();
    return { ok: true };
  });

  ipcMain.handle('system:open-external', async (_event, url) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, error: 'Sadece http ve https bağlantıları açılır.' };
      }
      await shell.openExternal(url);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Bağlantı geçersiz.' };
    }
  });

  ipcMain.handle('system:copy', async (_event, text) => {
    clipboard.writeText(String(text || ''));
    return { ok: true };
  });

  ipcMain.handle('system:show-item', async (_event, targetPath) => {
    const clean = String(targetPath || '');
    if (!clean || !clean.startsWith(workspaceRoot()) || !fs.existsSync(clean)) {
      return { ok: false, error: 'Dosya bulunamadı.' };
    }
    shell.showItemInFolder(clean);
    return { ok: true };
  });

  ipcMain.handle('system:info', async () => ({
    ok: true,
    platform: process.platform,
    version: app.getVersion(),
    userData: userDataDir(),
    workspace: workspaceRoot(),
    isPackaged: app.isPackaged,
  }));

  ipcMain.handle('window:minimize', async () => {
    if (mainWindow) mainWindow.minimize();
    return { ok: true };
  });

  ipcMain.handle('window:toggle-maximize', async () => {
    if (!mainWindow) return { ok: true };
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return { ok: true, maximized: mainWindow.isMaximized() };
  });

  ipcMain.handle('window:close', async () => {
    if (mainWindow) mainWindow.close();
    return { ok: true };
  });

  ipcMain.handle('window:is-maximized', async () => ({
    ok: true,
    maximized: mainWindow ? mainWindow.isMaximized() : false,
  }));
}

/* ------------------------------------------------------------------ */
/* App lifecycle                                                       */
/* ------------------------------------------------------------------ */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    if (isMac) {
      const template = [
        { role: 'appMenu' },
        { role: 'editMenu' },
        { role: 'viewMenu' },
        { role: 'windowMenu' },
      ];
      Menu.setApplicationMenu(Menu.buildFromTemplate(template));
    } else {
      Menu.setApplicationMenu(null);
    }
    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    detachStudioView();
  });
}

// Keep dialog import used for future confirmations without lint noise
void dialog;
