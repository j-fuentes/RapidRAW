import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

const host = process.env.TAURI_DEV_HOST;

const switchedModules = {
  '@tauri-apps/api/core': 'core',
  '@tauri-apps/api/event': 'event',
  '@tauri-apps/api/path': 'path',
  '@tauri-apps/plugin-dialog': 'dialog',
};
const sourceRoot = fileURLToPath(new URL('./src/', import.meta.url)).replace(/\\/g, '/');
const backendRoots = [`${sourceRoot}backend/`, `${sourceRoot}remote/`];
const backendSwitch = {
  name: 'rapidraw-backend-switch',
  enforce: 'pre',
  resolveId(source, importer) {
    const target = switchedModules[source];
    if (!target || !importer) return null;
    const from = importer.split('?')[0].replace(/\\/g, '/');
    if (!from.startsWith(sourceRoot) || backendRoots.some((root) => from.startsWith(root))) return null;
    return `${sourceRoot}backend/tauri/${target}.ts`;
  },
};

// https://vitejs.dev/config/
export default defineConfig(() => ({
  plugins: [backendSwitch, tailwindcss(), react()],

  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },

  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    minify: !process.env.TAURI_ENV_DEBUG,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
}));
