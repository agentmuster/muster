// One-way navigation and a user-mediated folder picker. Never expose the desktop key or generic IPC.
const {contextBridge, ipcRenderer} = require('electron');
ipcRenderer.on('muster:navigate', (_event, value) => {
  window.dispatchEvent(new CustomEvent('muster:navigate', {detail: String(value)}));
});
contextBridge.exposeInMainWorld('musterMac', {
  switchMode: (sample) => ipcRenderer.invoke('muster:switch-mode', sample),
  openPi: () => ipcRenderer.invoke('muster:pi-login'),
  chooseDirectory: () => ipcRenderer.invoke('muster:choose-directory'),
});
