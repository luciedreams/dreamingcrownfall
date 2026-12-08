// Brücke für die Sperrseite (Pflicht-Update): Versionen, Update-Zustand aus updater.js, Knöpfe.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lock', {
    info: () => ipcRenderer.invoke('dcf:lock:info'),
    state: () => ipcRenderer.invoke('dcf:update:state'),
    onState: (cb) => ipcRenderer.on('dcf:update:state', (_e, s) => cb(s)),
    check: () => ipcRenderer.invoke('dcf:update:check'),
    install: () => ipcRenderer.send('dcf:update:install'),
    releases: () => ipcRenderer.send('dcf:lock:releases'),
    quit: () => ipcRenderer.send('dcf:lock:quit'),
});
