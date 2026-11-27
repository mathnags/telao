const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  listSources: () => ipcRenderer.invoke('list-sources'),
  chooseSource: (id, audio) => ipcRenderer.invoke('choose-source', id, audio),
  iceServers: () => ipcRenderer.invoke('ice-servers'),
});
