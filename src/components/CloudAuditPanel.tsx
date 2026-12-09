import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  Check,
  CloudCog,
  LoaderCircle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { Button } from './Button';
import { getStore, useAppStore } from '../lib/store';
import { getCloudSyncAuth, getCloudSyncStatus, subscribeCloudSync } from '../lib/cloudSync';
import {
  ackProposals,
  getAuditStatus,
  loadAuditConfig,
  loadProposals,
  runAuditNow,
  saveAuditConfig,
  subscribeAuditStatus,
  uploadAuditSnapshot,
  type AuditConfig,
  type AuditProposal,
} from '../lib/cloudAudit';
import { toast } from '../lib/toast';

const EMPTY_CONFIG: AuditConfig = {
  enabled: false,
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  hasKey: false,
  lastRunAt: null,
  lastStatus: 'never',
  lastError: '',
};

function statusText(config: AuditConfig): string {
  if (!config.enabled) return '未开启';
  if (config.lastStatus === 'ok') return '最近一次成功';
  if (config.lastStatus === 'error') return '最近一次失败';
  return '等待第一次运行';
}

export function CloudAuditPanel() {
  const state = useAppStore();
  const cloudStatus = useSyncExternalStore(subscribeCloudSync, getCloudSyncStatus, getCloudSyncStatus);
  const auditStatus = useSyncExternalStore(subscribeAuditStatus, getAuditStatus, getAuditStatus);
  const [config, setConfig] = useState<AuditConfig>(EMPTY_CONFIG);
  const [enabled, setEnabled] = useState(false);
  const [baseUrl, setBaseUrl] = useState(EMPTY_CONFIG.baseUrl);
  const [model, setModel] = useState(EMPTY_CONFIG.model);
  const [apiKey, setApiKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [proposals, setProposals] = useState<AuditProposal[]>([]);
  const [proposalLoading, setProposalLoading] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const hasCloud = Boolean(getCloudSyncAuth());

  const cardCount = state.cards.length;
  const sourceCount = state.sources.length;

  useEffect(() => {
    if (!hasCloud) return;
    let alive = true;
    setLoading(true);
    void loadAuditConfig()
      .then((next) => {
        if (!alive) return;
        setConfig(next);
        setEnabled(next.enabled);
        setBaseUrl(next.baseUrl || EMPTY_CONFIG.baseUrl);
        setModel(next.model || EMPTY_CONFIG.model);
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : '读取云端整理配置失败。';
        // A just-created sync room can take a moment to appear in D1.
        if (alive && !/unauthorized/i.test(message)) toast(message, 'error');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [hasCloud, cloudStatus.revision]);

  async function save() {
    setSaving(true);
    try {
      await saveAuditConfig({
        enabled,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setApiKey('');
      const next = await loadAuditConfig();
      setConfig(next);
      toast(enabled ? '云端整理已开启，每天 03:00 自动运行。' : '云端整理已关闭。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败。', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function upload() {
    try {
      const bytes = await uploadAuditSnapshot();
      toast(`已上传当前快照（${Math.round(bytes / 1024)} KB）。`, 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '上传快照失败。', 'error');
    }
  }

  async function runNow() {
    try {
      await uploadAuditSnapshot();
      const result = await runAuditNow();
      toast(`云端整理完成，生成 ${result.count} 条建议。`, 'success');
      await refreshProposals();
      const next = await loadAuditConfig();
      setConfig(next);
    } catch (error) {
      toast(error instanceof Error ? error.message : '云端整理失败。', 'error');
    }
  }

  async function refreshProposals() {
    setProposalLoading(true);
    try {
      const result = await loadProposals();
      setProposals(result.items);
    } catch (error) {
      toast(error instanceof Error ? error.message : '读取建议失败。', 'error');
    } finally {
      setProposalLoading(false);
    }
  }

  async function accept(proposal: AuditProposal) {
    try {
      getStore().updateCard(proposal.cardId, {
        prompt: proposal.after.prompt,
        answer: proposal.after.answer,
        explanation: proposal.after.explanation,
        ...(proposal.after.options ? { options: proposal.after.options } : {}),
        ...(proposal.after.correctIndex !== undefined ? { correctIndex: proposal.after.correctIndex } : {}),
      });
      await ackProposals([proposal.id]);
      setProposals((current) => current.filter((item) => item.id !== proposal.id));
      toast('已接受并写入题库。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '应用建议失败。', 'error');
    }
  }

  async function reject(proposal: AuditProposal) {
    try {
      await ackProposals([proposal.id]);
      setProposals((current) => current.filter((item) => item.id !== proposal.id));
    } catch (error) {
      toast(error instanceof Error ? error.message : '忽略建议失败。', 'error');
    }
  }

  const status = useMemo(
    () => (loading ? '读取中' : auditStatus.running ? '整理中' : auditStatus.uploading ? '上传中' : statusText(config)),
    [loading, auditStatus.running, auditStatus.uploading, config],
  );

  return (
    <section className="panel settings-panel cloud-audit-panel">
      <div className="settings-head">
        <div>
          <p className="eyebrow"><CloudCog size={14} /> 云端自动整理</p>
          <h2>每天 03:00，让模型再审一遍。</h2>
        </div>
        <span className={config.enabled ? 'status-pill on' : 'status-pill'}>{status}</span>
      </div>

      <p className="settings-lede">
        云端任务会在北京时间每天 03:00 运行，处理最近 12 张卡：清理题干里的答案、对齐选择题选项、补解析、标出可疑题。
        生成的是建议，不会自动覆盖题库。
      </p>

      <div className="cloud-audit-warning">
        <ShieldAlert size={15} />
        <span>
          这项功能需要把资料/题目快照交给 Cloudflare 定时任务读取，模型 Key 也会加密保存在服务端。
          主云同步仍然是端到端加密；自动整理是单独的取舍。开启前请确认你接受这一点。
        </span>
      </div>

      {!hasCloud ? (
        <p className="cloud-audit-empty">先启用上面的「云同步」，云端整理才知道往哪个同步房间写回。</p>
      ) : (
        <>
          <div className="cloud-audit-grid">
            <label className="field">
              <span>模型 API 地址</span>
              <input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.deepseek.com" spellCheck={false} />
            </label>
            <label className="field">
              <span>模型名</span>
              <input value={model} onChange={(event) => setModel(event.target.value)} placeholder="deepseek-flash" spellCheck={false} />
            </label>
            <label className="field field-wide">
              <span>API Key {config.hasKey ? '（已保存，留空不修改）' : ''}</span>
              <input
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={config.hasKey ? '已保存' : '只提交给 Cloudflare，加密保存'}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          </div>

          <label className="check-row cloud-audit-switch">
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            <span>每天自动运行（北京时间 03:00）</span>
          </label>

          <div className="cloud-audit-actions">
            <Button variant="primary" icon={saving ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} onClick={save} disabled={saving}>
              保存设置
            </Button>
            <Button variant="secondary" icon={<Upload size={15} />} onClick={upload}>
              上传当前快照
            </Button>
            <Button variant="secondary" icon={auditStatus.running ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />} onClick={runNow} disabled={auditStatus.running || !config.hasKey}>
              立即整理一次
            </Button>
            <Button variant="ghost" icon={proposalLoading ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />} onClick={refreshProposals} disabled={proposalLoading}>
              刷新建议
            </Button>
          </div>

          <p className="cloud-audit-meta">
            当前资料 {sourceCount} 篇 · 卡片 {cardCount} 张 · 上次运行：{config.lastRunAt ? new Date(config.lastRunAt).toLocaleString('zh-CN') : '尚未运行'}
            {config.lastError ? ` · ${config.lastError}` : ''}
          </p>

          <div className="cloud-audit-proposals">
            <div className="adaptive-preview-head">
              <div>
                <p className="eyebrow"><Sparkles size={14} /> 待确认建议</p>
                <strong>{proposals.length ? `${proposals.length} 条建议` : '暂无待确认建议'}</strong>
              </div>
            </div>
            {proposals.length === 0 ? (
              <p className="cloud-audit-empty">每天自动运行后会出现在这里；也可以点「立即整理一次」。</p>
            ) : (
              <div className="audit-proposal-list">
                {proposals.map((proposal) => {
                  const open = expanded === proposal.id;
                  return (
                    <article className="audit-proposal" key={proposal.id}>
                      <div className="audit-proposal-head">
                        <div>
                          <span className="type-badge">建议修改</span>
                          <strong>{proposal.reason || '模型认为这道题需要整理'}</strong>
                        </div>
                        <span className="audit-confidence">{Math.round((proposal.confidence || 0) * 100)}%</span>
                      </div>
                      <p className="audit-before">{proposal.before.prompt}</p>
                      <button type="button" className="text-action" onClick={() => setExpanded(open ? null : proposal.id)}>
                        {open ? '收起对比' : '查看修改前后'}
                      </button>
                      {open && (
                        <div className="audit-diff">
                          <div>
                            <span>修改前答案</span>
                            <p>{proposal.before.answer}</p>
                          </div>
                          <div>
                            <span>修改后题干</span>
                            <p>{proposal.after.prompt}</p>
                            <span>修改后答案</span>
                            <p>{proposal.after.answer}</p>
                          </div>
                        </div>
                      )}
                      <div className="audit-proposal-actions">
                        <Button variant="ghost" size="sm" icon={<X size={14} />} onClick={() => void reject(proposal)}>
                          忽略
                        </Button>
                        <Button variant="primary" size="sm" icon={<Check size={14} />} onClick={() => void accept(proposal)}>
                          接受并写入
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {config.lastStatus === 'error' && (
            <p className="cloud-audit-error"><AlertTriangle size={13} /> {config.lastError || '上次运行失败。'}</p>
          )}
        </>
      )}
    </section>
  );
}
