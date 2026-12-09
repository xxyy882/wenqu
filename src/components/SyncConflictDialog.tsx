import { useEffect, useState } from 'react';
import { AlertTriangle, Cloud, Database, RefreshCw } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';
import { getStore } from '../lib/store';
import type { AppState } from '../lib/types';
import { fmtDateTime } from '../lib/utils';
import { toast } from '../lib/toast';

interface ConflictDetail {
  state: AppState;
  revision: number;
  savedAt?: string | null;
  local: AppState;
}

export function SyncConflictDialog() {
  const [detail, setDetail] = useState<ConflictDetail | null>(null);

  useEffect(() => {
    const onConflict = (event: Event) => {
      setDetail((event as CustomEvent<ConflictDetail>).detail);
    };
    window.addEventListener('wenqu:sync-conflict', onConflict);
    return () => window.removeEventListener('wenqu:sync-conflict', onConflict);
  }, []);

  if (!detail) return null;

  const remote = detail.state;
  const local = detail.local;

  return (
    <Modal
      open={Boolean(detail)}
      onClose={() => { getStore().deferConflict(); setDetail(null); }}
      size="md"
      title="另一台设备更新了数据"
      subtitle="问渠检测到同步冲突。为避免覆盖你刚做的复习，请选择保留哪一边。"
      footer={
        <div className="modal-footer-row">
          <span className="modal-footer-meta">服务器版本：{detail.savedAt ? fmtDateTime(detail.savedAt) : '刚刚'}</span>
          <div className="modal-footer-actions">
            <Button variant="ghost" onClick={() => { getStore().deferConflict(); setDetail(null); toast('冲突暂未处理，下一次修改时会再次提示。', 'info'); }}>稍后处理</Button>
            <Button
              variant="secondary"
              icon={<RefreshCw size={15} />}
              onClick={() => {
                getStore().resolveConflictWithRemote(remote, detail.revision);
                setDetail(null);
                toast('已载入另一台设备的版本。', 'success');
              }}
            >
              载入另一台设备
            </Button>
            <Button
              variant="primary"
              icon={<Database size={15} />}
              onClick={() => {
                getStore().overwriteConflict(detail.revision);
                setDetail(null);
                toast('已用本机版本覆盖同步数据。', 'success');
              }}
            >
              保留本机并覆盖
            </Button>
          </div>
        </div>
      }
    >
      <div className="sync-conflict">
        <div className="sync-conflict-note">
          <AlertTriangle size={18} />
          <p>通常只有两台设备同时修改时才会出现。建议先选「载入另一台设备」，确认那台设备的记录后再继续。</p>
        </div>
        <div className="sync-compare">
          <div>
            <p className="eyebrow"><Cloud size={13} /> 服务器版本</p>
            <strong>{remote.sources.length} 篇资料 · {remote.cards.length} 张卡</strong>
            <span>{remote.reviews.length} 条复习记录 · {remote.chats.length} 个追问</span>
          </div>
          <div>
            <p className="eyebrow"><Database size={13} /> 本机版本</p>
            <strong>{local.sources.length} 篇资料 · {local.cards.length} 张卡</strong>
            <span>{local.reviews.length} 条复习记录 · {local.chats.length} 个追问</span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
