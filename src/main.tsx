import './lib/polyfills';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { PairingScreen } from './components/PairingScreen';
import { initScheduler } from './lib/fsrs';
import { getStore, initAppStore } from './lib/store';
import { bootstrapStorage } from './lib/server';
import { initPwa, isAndroidApp, isStaticWebApp } from './lib/pwa';
import { consumeSyncLink, initCloudSync } from './lib/cloudSync';
import { initCloudAudit } from './lib/cloudAudit';
import { toast } from './lib/toast';
import './styles.css';

initPwa();
if (window.location.hostname.endsWith('.deed.page')) {
  document.documentElement.dataset.deed = '1';
}

async function boot() {
  const rootElement = document.getElementById('root');
  if (!rootElement) throw new Error('Missing #root');
  rootElement.innerHTML = `
    <div class="boot-screen">
      <img src="/icon.svg" alt="" />
      <strong>问渠</strong>
      <span>正在整理今日的记忆…</span>
    </div>
  `;

  try {
    await initScheduler();
    const storage = isStaticWebApp() || isAndroidApp() ? ({ mode: 'local' } as const) : await bootstrapStorage();

    if (storage.mode === 'server' && storage.unauthorized) {
      createRoot(rootElement).render(<PairingScreen />);
      return;
    }

    if (storage.mode === 'server') {
      initAppStore({
        mode: 'server',
        initialState: storage.state,
        revision: storage.revision,
        serverInfo: storage.info,
      });
      // First run of the desktop server: publish the local cache (or the sample deck).
      if (!storage.state) getStore().syncNow();
    } else {
      initAppStore({ mode: 'local' });
    }

    initCloudSync();
    void initCloudAudit();
    void consumeSyncLink()
      .then((code) => {
        if (code) toast('已通过二维码加入云同步，正在合并数据。', 'success');
      })
      .catch((error) => toast(error instanceof Error ? error.message : '二维码同步码无法加入。', 'error'));
    document.documentElement.dataset.theme = getStore().getSnapshot().settings.theme;
    createRoot(rootElement).render(<App />);

    if (import.meta.env.PROD && 'serviceWorker' in navigator && window.location.protocol === 'https:') {
      const registerServiceWorker = () => {
        navigator.serviceWorker
          .register(new URL('sw.js', document.baseURI).pathname)
          .then(async () => {
            await navigator.serviceWorker.ready;
            // The first visit has no controller yet. One reload makes the PWA
            // genuinely offline-capable without asking the user to understand SW.
            if (!navigator.serviceWorker.controller && sessionStorage.getItem('wenqu-sw-reloaded') !== '1') {
              sessionStorage.setItem('wenqu-sw-reloaded', '1');
              window.location.reload();
            }
          })
          .catch(() => undefined);
      };
      if (document.readyState === 'complete') registerServiceWorker();
      else window.addEventListener('load', registerServiceWorker, { once: true });
    }
  } catch (error) {
    console.error(error);
    rootElement.innerHTML = `
      <div class="boot-screen boot-error">
        <img src="/icon.svg" alt="" />
        <strong>问渠没有启动</strong>
        <span>${error instanceof Error ? error.message : '未知错误'}</span>
        <button onclick="location.reload()">重新加载</button>
      </div>
    `;
  }
}

void boot();
