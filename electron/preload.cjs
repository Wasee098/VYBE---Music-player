'use strict';

const { contextBridge } = require('electron');

// Minimal read-only desktop marker. No Node.js APIs, filesystem access,
// or unrestricted IPC bridges are exposed to the renderer process.
contextBridge.exposeInMainWorld(
  'vybeDesktop',
  Object.freeze({
    isDesktop: true,
    platform: process.platform,
  }),
);
