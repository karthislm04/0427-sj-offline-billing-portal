const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  query: (payload) => ipcRenderer.invoke('db-query', payload),
  backup: () => ipcRenderer.invoke('backup-data'),
  printToPDF: () => window.print(),
  generatePdf: () => ipcRenderer.invoke('generate-pdf'),
  logout: () => ipcRenderer.invoke('app-logout'),
  relaunch: () => ipcRenderer.invoke('app-relaunch')
});