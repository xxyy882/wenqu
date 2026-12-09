import { useEffect, useState, useSyncExternalStore } from 'react';
import * as QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  Cloud,
  Copy,
  LoaderCircle,
  RefreshCw,
  Unplug,
} from 'lucide-react';
import { Button } from './Button';
import {
  createCloudSync,
  disableCloudSync,
  getCloudSyncCode,
  getCloudSyncStatus,
  joinCloudSync,
  subscribeCloudSync,
  syncNow,
} from '../lib/cloudSync';
import { copyText, fmtRelativeTime } from '../lib/utils';
import { toast } from '../lib/toast';

function phaseLabel(phase: ReturnType<typeof getCloudSyncStatus>['phase']): string {
  if (phase === 'syncing') return '同步中';
  if (phase === 'error') return '同步出错';
  if (phase === 'idle') return '已连接';
  return '未开启';
}

export function CloudSyncPanel() {
  const status = useSyncExternalStore(subscribeCloudSync, getCloudSyncStatus, getCloudSyncStatus);
  const [code, setCode] = useState(getCloudSyncCode() ?? '');
  const [joinCode, setJoinCode] = useState('');
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setCode(getCloudSyncCode() ?? '');
  }, [status.configured, status.revision]);

  useEffect(() => {
    if (!code) {
      setQr('');
      return;
    }
    let alive = true;
    const link = `${window.location.origin}/#/settings?sync=${encodeURIComponent(code)}`;
    void QRCode.toDataURL(link, {
      width: 220,
      margin: 1,
      color: { dark: '#1c2b25', light: '#f4efe4' },
    }).then((value) => {
      if (alive) setQr(value);
    });
    return () => {
      alive = false;
    };
  }, [code]);

  function create() {
    setBusy(true);
    try {
      const next = createCloudSync();
      setCode(next);
      toast('已创建同步码；在手机上输入或扫码即可。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '创建同步失败。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function join() {
    if (!joinCode.trim()) {
      toast('先粘贴手机/电脑上的同步码。', 'info');
      return;
    }
    setBusy(true);
    try {
      await joinCloudSync(joinCode.trim());
      setJoinCode('');
      setCode(getCloudSyncCode() ?? '');
      toast('已加入同步，正在合并两台设备的数据。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '同步码无法识别。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!code) return;
    try {
      await copyText(code);
      toast('同步码已复制。', 'success');
    } catch {
      toast('复制失败。', 'error');
    }
  }

  return (
    <section className="panel settings-panel cloud-sync-panel">
      <div className="settings-head">
        <div>
          <p className="eyebrow"><Cloud size={14} /> 云同步</p>
          <h2>手机和电脑，始终是同一份。</h2>
        </div>
        <span className={status.configured ? (status.phase === 'error' ? 'status-pill warn' : 'status-pill on') : 'status-pill'}>
          {phaseLabel(status.phase)}
        </span>
      </div>

      <p className="settings-lede">
        本地优先：断网也能学；有网时会把修改加密后同步到 Cloudflare。同步码同时包含房间、令牌和密钥，只给信任的设备。
      </p>

      {!status.configured ? (
        <div className="cloud-sync-setup">
          <div className="cloud-sync-create">
            <strong>第一次使用</strong>
            <p>在电脑上创建同步码，然后在手机输入同一串码。</p>
            <Button variant="primary" icon={busy ? <LoaderCircle size={15} className="spin" /> : <Cloud size={15} />} onClick={create} disabled={busy}>
              创建同步码
            </Button>
          </div>
          <div className="cloud-sync-join">
            <strong>已有同步码</strong>
            <textarea
              value={joinCode}
              onChange={(event) => setJoinCode(event.target.value)}
              rows={3}
              placeholder="粘贴 wq1.xxxxxxxx.xxxxxxxx.xxxxxxxx"
              spellCheck={false}
            />
            <Button variant="secondary" size="sm" icon={<Check size={14} />} onClick={join} disabled={busy}>
              加入同步
            </Button>
          </div>
        </div>
      ) : (
        <div className="cloud-sync-connected">
          <div className="cloud-sync-code-row">
            <div className="cloud-sync-code">
              <span>同步码</span>
              <code>{code}</code>
            </div>
            <button type="button" className="icon-btn" aria-label="复制同步码" onClick={copy}><Copy size={15} /></button>
          </div>
          {qr && <img className="cloud-sync-qr" src={qr} alt="云同步二维码" />}
          <div className="cloud-sync-actions">
            <Button variant="secondary" size="sm" icon={status.phase === 'syncing' ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} onClick={() => void syncNow()} disabled={status.phase === 'syncing'}>
              立即同步
            </Button>
            <Button variant="ghost" size="sm" icon={<Unplug size={14} />} onClick={() => { if (window.confirm('断开云同步？本地数据会保留，但两台设备不再自动同步。')) { disableCloudSync(); setCode(''); toast('已断开云同步。', 'info'); } }}>
              断开
            </Button>
            <span className="cloud-sync-meta">
              {status.lastSyncedAt ? `上次同步：${fmtRelativeTime(status.lastSyncedAt)}` : '等待第一次同步'}
              {status.revision ? ` · r${status.revision}` : ''}
            </span>
          </div>
          {status.error && <p className="cloud-sync-error"><AlertTriangle size={13} /> {status.error}</p>}
          <p className="cloud-sync-hint">两端都有网时会自动同步；一端离线时先保存在本地，联网后自动合并。同步码不要发到公开群聊。</p>
        </div>
      )}
    </section>
  );
}
