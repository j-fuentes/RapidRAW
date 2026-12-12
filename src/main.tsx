import React from 'react';
import { createRoot } from 'react-dom/client';
import { getCurrentWindow } from '@tauri-apps/api/window';
import App from './App';
import ViewerWindow from './window/ViewerWindow';
import { installFrontendLogBridge } from './utils/frontendLogBridge';
import { initDisplayScale } from './utils/displayScale';
import { initBackend, isRemoteBackend } from './remote/backend';
import { notifyBackendProblem } from './remote/notice';
import './styles.css';

installFrontendLogBridge();
initDisplayScale();

initBackend().finally(() => {
  const isViewerWindow = getCurrentWindow().label === 'viewer' && !isRemoteBackend();
  const root = createRoot(document.getElementById('root')!);
  root.render(<React.StrictMode>{isViewerWindow ? <ViewerWindow /> : <App />}</React.StrictMode>);
  notifyBackendProblem();
});
