const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('uas', {
  platform: process.platform,
  isDesktop: true,
  github: {
    status: () => invoke('github:status'),
    login: (token) => invoke('github:login', token),
    logout: () => invoke('github:logout'),
    listRepos: () => invoke('github:list-repos'),
    branches: (owner, repo) => invoke('github:branches', owner, repo),
    createRepo: (payload) => invoke('github:create-repo', payload),
    updateRepo: (owner, repo, patch) => invoke('github:update-repo', owner, repo, patch),
    deleteRepo: (owner, repo) => invoke('github:delete-repo', owner, repo),
  },
  studio: {
    show: (url) => invoke('studio:show', url),
    hide: () => invoke('studio:hide'),
    setBounds: (bounds) => invoke('studio:set-bounds', bounds),
    navigate: (url) => invoke('studio:navigate', url),
    back: () => invoke('studio:back'),
    reload: () => invoke('studio:reload'),
    resetSession: () => invoke('studio:reset-session'),
    onNav: (callback) => {
      const listener = (_event, data) => callback(data);
      ipcRenderer.on('studio:nav', listener);
      return () => ipcRenderer.removeListener('studio:nav', listener);
    },
  },
  projects: {
    list: () => invoke('projects:list'),
    importRepo: (payload) => invoke('projects:import', payload),
    remove: (id, deleteFiles) => invoke('projects:remove', id, deleteFiles),
    openFolder: (id) => invoke('projects:open-folder', id),
  },
  system: {
    openExternal: (url) => invoke('system:open-external', url),
    copy: (text) => invoke('system:copy', text),
    showItem: (targetPath) => invoke('system:show-item', targetPath),
    info: () => invoke('system:info'),
  },
  window: {
    minimize: () => invoke('window:minimize'),
    toggleMaximize: () => invoke('window:toggle-maximize'),
    close: () => invoke('window:close'),
    isMaximized: () => invoke('window:is-maximized'),
  },
});
