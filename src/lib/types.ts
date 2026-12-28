export interface GhUser {
  login: string;
  name: string;
  avatarUrl: string;
  htmlUrl: string;
}

export interface AuthState {
  ok?: boolean;
  authenticated: boolean;
  user?: GhUser;
  scopes?: string;
  source?: string;
  error?: string;
}

export interface RepoPermissions {
  admin?: boolean;
  maintain?: boolean;
  push?: boolean;
  triage?: boolean;
  pull?: boolean;
}

export interface Repo {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  ownerAvatar: string;
  description: string;
  private: boolean;
  visibility: string;
  htmlUrl: string;
  cloneUrl: string;
  defaultBranch: string;
  language: string;
  stars: number;
  forks: number;
  updatedAt: string;
  pushedAt: string;
  fork: boolean;
  archived: boolean;
  homepage: string;
  topics: string[];
  sizeKb: number;
  permissions: RepoPermissions | null;
}

export interface RepoListResult {
  ok: boolean;
  repos?: Repo[];
  error?: string;
}

export interface RepoResult {
  ok: boolean;
  repo?: Repo;
  error?: string;
}

export interface BranchResult {
  ok: boolean;
  branches?: string[];
  error?: string;
}

export interface CreateRepoPayload {
  name: string;
  description?: string;
  private?: boolean;
  autoInit?: boolean;
}

export interface RepoPatch {
  name?: string;
  description?: string;
  homepage?: string;
  private?: boolean;
  archived?: boolean;
  topics?: string[];
}

export interface ProjectRecord {
  id: string;
  repoFullName: string;
  name: string;
  mode: 'import' | 'mix';
  branch: string;
  path: string;
  htmlUrl: string;
  cloneUrl: string;
  createdAt: string;
}

export interface ImportPayload {
  repo: Repo;
  mode: 'import' | 'mix';
  branch: string;
}

export interface ImportResult {
  ok: boolean;
  error?: string;
  project?: ProjectRecord;
  mixFile?: string;
  zipFile?: string;
  mixPreview?: string;
  copied?: boolean;
  steps?: string[];
}

export interface StudioNav {
  url: string;
  title: string;
  canGoBack: boolean;
}

export interface SystemInfo {
  ok?: boolean;
  platform: string;
  version: string;
  userData: string;
  workspace: string;
  isPackaged: boolean;
}

export interface UasApi {
  platform: string;
  isDesktop: boolean;
  github: {
    status: () => Promise<AuthState>;
    login: (token: string) => Promise<AuthState>;
    logout: () => Promise<{ ok: boolean }>;
    listRepos: () => Promise<RepoListResult>;
    branches: (owner: string, repo: string) => Promise<BranchResult>;
    createRepo: (payload: CreateRepoPayload) => Promise<RepoResult>;
    updateRepo: (owner: string, repo: string, patch: RepoPatch) => Promise<RepoResult>;
    deleteRepo: (owner: string, repo: string) => Promise<{ ok: boolean; error?: string }>;
  };
  studio: {
    show: (url?: string) => Promise<{ ok: boolean; error?: string }>;
    hide: () => Promise<{ ok: boolean }>;
    setBounds: (bounds: { x: number; y: number; width: number; height: number }) => Promise<{ ok: boolean }>;
    navigate: (url: string) => Promise<{ ok: boolean }>;
    back: () => Promise<{ ok: boolean }>;
    reload: () => Promise<{ ok: boolean }>;
    resetSession: () => Promise<{ ok: boolean }>;
    onNav: (callback: (nav: StudioNav) => void) => () => void;
  };
  projects: {
    list: () => Promise<{ ok: boolean; projects: ProjectRecord[] }>;
    importRepo: (payload: ImportPayload) => Promise<ImportResult>;
    remove: (id: string, deleteFiles: boolean) => Promise<{ ok: boolean; error?: string }>;
    openFolder: (id: string) => Promise<{ ok: boolean; error?: string }>;
  };
  system: {
    openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>;
    copy: (text: string) => Promise<{ ok: boolean }>;
    showItem: (targetPath: string) => Promise<{ ok: boolean; error?: string }>;
    info: () => Promise<SystemInfo>;
  };
  window: {
    minimize: () => Promise<{ ok: boolean }>;
    toggleMaximize: () => Promise<{ ok: boolean; maximized?: boolean }>;
    close: () => Promise<{ ok: boolean }>;
    isMaximized: () => Promise<{ ok: boolean; maximized?: boolean }>;
  };
}

declare global {
  interface Window {
    uas?: UasApi;
  }
}
