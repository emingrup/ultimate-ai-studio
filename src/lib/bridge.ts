import type {
  AuthState,
  BranchResult,
  CreateRepoPayload,
  GhUser,
  ImportPayload,
  ImportResult,
  ProjectRecord,
  Repo,
  RepoListResult,
  RepoPatch,
  RepoResult,
  StudioNav,
  SystemInfo,
  UasApi,
} from './types';

const GH = 'https://api.github.com';
const TOKEN_KEY = 'uas.token';
const PROJECTS_KEY = 'uas.projects';
const STUDIO_HOME = 'https://aistudio.google.com/apps';

interface GhResponse {
  ok: boolean;
  status: number;
  data?: unknown;
  error?: string;
}

function hint(status: number, message: string): string {
  if (status === 401) return 'GitHub jetonu geçersiz veya süresi dolmuş. Yeniden giriş yapın.';
  if (status === 403 && /rate limit/i.test(message)) return 'GitHub istek sınırı aşıldı. Bir süre sonra tekrar deneyin.';
  if (status === 403 || status === 404) {
    return 'Yetki yok. Jeton kapsamlarında repo, workflow ve silme için delete_repo olmalı.';
  }
  if (status === 422) return message || 'GitHub veriyi kabul etmedi.';
  return message || `GitHub isteği başarısız (HTTP ${status}).`;
}

async function gh(token: string, method: string, apiPath: string, body?: unknown): Promise<GhResponse> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`${GH}${apiPath}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    return { ok: false, status: 0, error: `Ağ hatası: ${err instanceof Error ? err.message : String(err)}` };
  }

  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const message = (data as { message?: string } | null)?.message || res.statusText || 'Bilinmeyen hata';
    return { ok: false, status: res.status, error: hint(res.status, message) };
  }
  return { ok: true, status: res.status, data };
}

function normalizeUser(raw: Record<string, unknown>): GhUser {
  return {
    login: String(raw.login || ''),
    name: String(raw.name || raw.login || ''),
    avatarUrl: String(raw.avatar_url || ''),
    htmlUrl: String(raw.html_url || ''),
  };
}

function mapRepo(raw: Record<string, unknown>): Repo {
  const owner = (raw.owner || {}) as Record<string, unknown>;
  return {
    id: Number(raw.id || 0),
    name: String(raw.name || ''),
    fullName: String(raw.full_name || ''),
    owner: String(owner.login || ''),
    ownerAvatar: String(owner.avatar_url || ''),
    description: String(raw.description || ''),
    private: Boolean(raw.private),
    visibility: String(raw.visibility || (raw.private ? 'private' : 'public')),
    htmlUrl: String(raw.html_url || ''),
    cloneUrl: String(raw.clone_url || ''),
    defaultBranch: String(raw.default_branch || 'main'),
    language: String(raw.language || ''),
    stars: Number(raw.stargazers_count || 0),
    forks: Number(raw.forks_count || 0),
    updatedAt: String(raw.updated_at || ''),
    pushedAt: String(raw.pushed_at || ''),
    fork: Boolean(raw.fork),
    archived: Boolean(raw.archived),
    homepage: String(raw.homepage || ''),
    topics: Array.isArray(raw.topics) ? raw.topics.map(String) : [],
    sizeKb: Number(raw.size || 0),
    permissions: (raw.permissions as Repo['permissions']) || null,
  };
}

function storageGet(key: string): string {
  try {
    return window.localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function readProjects(): ProjectRecord[] {
  try {
    const parsed = JSON.parse(storageGet(PROJECTS_KEY) || '[]');
    return Array.isArray(parsed) ? (parsed as ProjectRecord[]) : [];
  } catch {
    return [];
  }
}

function writeProjects(list: ProjectRecord[]): void {
  try {
    window.localStorage.setItem(PROJECTS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Clipboard may be blocked without a user gesture
  }
}

function openStudio(url: string): void {
  window.open(url || STUDIO_HOME, '_blank', 'noopener');
}

function createBrowserFallback(): UasApi {
  const token = () => storageGet(TOKEN_KEY);

  const browserAuth = async (rawToken: string): Promise<AuthState> => {
    const res = await gh(rawToken, 'GET', '/user');
    if (!res.ok) return { ok: false, authenticated: false, error: res.error };
    return { ok: true, authenticated: true, user: normalizeUser(res.data as Record<string, unknown>) };
  };

  return {
    platform: 'web',
    isDesktop: false,
    github: {
      status: async () => {
        const t = token();
        if (!t) return { ok: true, authenticated: false };
        return browserAuth(t);
      },
      login: async (rawToken: string) => {
        const clean = rawToken.trim();
        if (!clean) return { ok: false, authenticated: false, error: 'Jeton boş olamaz.' };
        const res = await browserAuth(clean);
        if (res.ok) {
          try {
            window.localStorage.setItem(TOKEN_KEY, clean);
          } catch {
            // Ignore storage errors
          }
        }
        return res;
      },
      logout: async () => {
        try {
          window.localStorage.removeItem(TOKEN_KEY);
        } catch {
          // Ignore storage errors
        }
        return { ok: true };
      },
      listRepos: async (): Promise<RepoListResult> => {
        const t = token();
        if (!t) return { ok: false, error: 'Önce GitHub ile giriş yapın.' };
        const all: Repo[] = [];
        for (let page = 1; page <= 10; page += 1) {
          const res = await gh(
            t,
            'GET',
            `/user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=100&page=${page}`
          );
          if (!res.ok) return { ok: false, error: res.error };
          const batch = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
          all.push(...batch.map(mapRepo));
          if (batch.length < 100) break;
        }
        return { ok: true, repos: all };
      },
      branches: async (owner: string, repo: string): Promise<BranchResult> => {
        const t = token();
        if (!t) return { ok: false, error: 'Önce GitHub ile giriş yapın.' };
        const res = await gh(t, 'GET', `/repos/${owner}/${repo}/branches?per_page=100`);
        if (!res.ok) return { ok: false, error: res.error };
        const list = Array.isArray(res.data) ? (res.data as { name: string }[]) : [];
        return { ok: true, branches: list.map((b) => b.name) };
      },
      createRepo: async (payload: CreateRepoPayload): Promise<RepoResult> => {
        const t = token();
        if (!t) return { ok: false, error: 'Önce GitHub ile giriş yapın.' };
        const name = payload.name.trim();
        if (!name) return { ok: false, error: 'Repo adı gerekli.' };
        const res = await gh(t, 'POST', '/user/repos', {
          name,
          description: payload.description || '',
          private: Boolean(payload.private),
          auto_init: Boolean(payload.autoInit),
        });
        if (!res.ok) return { ok: false, error: res.error };
        return { ok: true, repo: mapRepo(res.data as Record<string, unknown>) };
      },
      updateRepo: async (owner: string, repo: string, patch: RepoPatch): Promise<RepoResult> => {
        const t = token();
        if (!t) return { ok: false, error: 'Önce GitHub ile giriş yapın.' };
        const body: Record<string, unknown> = {};
        if (typeof patch.name === 'string' && patch.name.trim()) body.name = patch.name.trim();
        if (typeof patch.description === 'string') body.description = patch.description;
        if (typeof patch.homepage === 'string') body.homepage = patch.homepage;
        if (typeof patch.private === 'boolean') body.private = patch.private;
        if (typeof patch.archived === 'boolean') body.archived = patch.archived;
        if (Array.isArray(patch.topics)) body.topics = patch.topics.slice(0, 20);
        if (Object.keys(body).length === 0) return { ok: false, error: 'Değişiklik yok.' };
        const res = await gh(t, 'PATCH', `/repos/${owner}/${repo}`, body);
        if (!res.ok) return { ok: false, error: res.error };
        return { ok: true, repo: mapRepo(res.data as Record<string, unknown>) };
      },
      deleteRepo: async (owner: string, repo: string) => {
        const t = token();
        if (!t) return { ok: false, error: 'Önce GitHub ile giriş yapın.' };
        const res = await gh(t, 'DELETE', `/repos/${owner}/${repo}`);
        if (!res.ok) {
          return { ok: false, error: res.status === 403 ? 'Repo silinemedi. Jetonun delete_repo kapsamı olmalı.' : res.error };
        }
        return { ok: true };
      },
    },
    studio: {
      show: async (url?: string) => {
        openStudio(url || STUDIO_HOME);
        return { ok: true };
      },
      hide: async () => ({ ok: true }),
      setBounds: async () => ({ ok: true }),
      navigate: async (url: string) => {
        openStudio(url);
        return { ok: true };
      },
      back: async () => ({ ok: true }),
      reload: async () => ({ ok: true }),
      resetSession: async () => {
        openStudio(STUDIO_HOME);
        return { ok: true };
      },
      onNav: () => () => {},
    },
    projects: {
      list: async () => ({ ok: true, projects: readProjects() }),
      importRepo: async (payload: ImportPayload): Promise<ImportResult> => {
        const { repo, mode, branch } = payload;
        if (mode === 'mix') {
          return {
            ok: false,
            error: 'Mix ile klonlama masaüstü uygulamasında çalışır. Android veya tarayıcıda yalnızca AI Studio bağlantısı açılır.',
          };
        }
        await copyText(repo.htmlUrl);
        const record: ProjectRecord = {
          id: `${repo.fullName}:import`,
          repoFullName: repo.fullName,
          name: repo.name,
          mode,
          branch: branch || repo.defaultBranch,
          path: '',
          htmlUrl: repo.htmlUrl,
          cloneUrl: repo.cloneUrl,
          createdAt: new Date().toISOString(),
        };
        writeProjects([record, ...readProjects().filter((p) => p.id !== record.id)]);
        openStudio(STUDIO_HOME);
        return {
          ok: true,
          project: record,
          copied: true,
          steps: [
            'Repo bağlantısı panoya kopyalandı.',
            'AI Studio yeni sekmede açıldı.',
            'Build sayfasında yazı kutusunun solundaki + (Add files) düğmesine basın.',
            'Import from GitHub varsa bağlantıyı yapıştırın. Yoksa ZIP indirip Upload files ile yükleyin.',
          ],
        };
      },
      remove: async (id: string) => {
        writeProjects(readProjects().filter((p) => p.id !== id));
        return { ok: true };
      },
      openFolder: async () => ({ ok: false, error: 'Klasör açma masaüstü uygulamasında çalışır.' }),
    },
    system: {
      openExternal: async (url: string) => {
        window.open(url, '_blank', 'noopener');
        return { ok: true };
      },
      copy: async (text: string) => {
        await copyText(text);
        return { ok: true };
      },
      showItem: async () => ({ ok: false, error: 'Dosya gösterme masaüstü uygulamasında çalışır.' }),
      info: async (): Promise<SystemInfo> => ({
        ok: true,
        platform: 'web',
        version: '1.0.0',
        userData: '',
        workspace: '',
        isPackaged: false,
      }),
    },
    window: {
      minimize: async () => ({ ok: true }),
      toggleMaximize: async () => ({ ok: true }),
      close: async () => ({ ok: true }),
      isMaximized: async () => ({ ok: true, maximized: false }),
    },
  };
}

export const isDesktop = Boolean(window.uas);
export const api: UasApi = window.uas ?? createBrowserFallback();
export const STUDIO_TABS: { label: string; url: string }[] = [
  { label: 'Build', url: 'https://aistudio.google.com/apps' },
  { label: 'Chat', url: 'https://aistudio.google.com/prompts/new' },
  { label: 'API Keys', url: 'https://aistudio.google.com/app/apikey' },
];
export const STUDIO_HOME_URL = STUDIO_HOME;
export type { StudioNav };
