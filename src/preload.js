const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  listSources: () => ipcRenderer.invoke('list-sources'),
  chooseSource: (id, audio) => ipcRenderer.invoke('choose-source', id, audio),
  readClipboard: () => (navigator.userActivation?.isActive ? ipcRenderer.invoke('read-clipboard') : Promise.resolve('')), // text only, read only, only right after a click
  iceServers: () => ipcRenderer.invoke('ice-servers'),
  onUpdateReady: (callback) => ipcRenderer.on('update-ready', (_e, version) => callback(String(version))),
  installUpdate: () => ipcRenderer.invoke('install-update'),
});
