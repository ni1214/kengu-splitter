'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kengu', {
  // Store
  getStoreValue: (key)         => ipcRenderer.invoke('get-store-value', key),
  setStoreValue: (key, value)  => ipcRenderer.invoke('set-store-value', { key, value }),

  // File / folder dialogs
  selectPdfFile:    ()            => ipcRenderer.invoke('select-pdf-file'),
  selectOutputFolder: (def)       => ipcRenderer.invoke('select-output-folder', def),
  getPdfInfo:       (filePath)    => ipcRenderer.invoke('get-pdf-info', filePath),
  checkProgressFile:(args)        => ipcRenderer.invoke('check-progress-file', args),

  // Processing
  startProcessing:  (params)      => ipcRenderer.invoke('start-processing', params),
  abortProcessing:  ()            => ipcRenderer.invoke('abort-processing'),

  // Shell
  openFolder: (folderPath) => ipcRenderer.invoke('open-folder', folderPath),
  openFile:   (filePath)   => ipcRenderer.invoke('open-file',   filePath),

  // Events from main → renderer
  onProgress: (cb) => {
    ipcRenderer.on('processing-progress', (_, data) => cb(data));
  },
  removeProgressListeners: () => {
    ipcRenderer.removeAllListeners('processing-progress');
  },
});
