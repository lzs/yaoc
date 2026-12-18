import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { initTauriBridge } from './tauriBridge';
import './styles.css';
import { applyTheme, loadTheme } from './theme';

applyTheme(loadTheme());
initTauriBridge();

async function renderApp() {
  const companion = await window.openclawApi?.getCompanionMode?.().catch(() => undefined);
  document.documentElement.dataset.companionTranslucent = String(
    Boolean(companion?.enabled && companion?.translucent)
  );
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App initialCompanion={companion} />
    </React.StrictMode>
  );
}

void renderApp();
