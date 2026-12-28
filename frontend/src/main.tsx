import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/index.css';
import { i18nReady } from '@/i18n';
import { App } from './App';
import { bootDone } from './lib/boot';

// index.html paints a static top bar (#boot) before any JS. The first shell that renders removes it (bootDone);
// this timer is only a safety net (an error page, a slow chunk).
window.setTimeout(bootDone, 4000);

void i18nReady.finally(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);
