import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Check,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FolderArchive,
  HelpCircle,
  KeyRound,
  Keyboard,
  LoaderCircle,
  Moon,
  QrCode,
  RefreshCw,
  Server,
  Smartphone,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Sun,
  TestTube2,
  Trash2,
  Upload,
  Wifi,
} from 'lucide-react';
import { Button } from '../components/Button';
import { InstallCard } from '../components/InstallCard';
import { CloudSyncPanel } from '../components/CloudSyncPanel';
import { CloudAuditPanel } from '../components/CloudAuditPanel';
import { getStore, useAppStore } from '../lib/store';
import { exportBackup, exportMarkdownZip, exportReviewsCsv } from '../lib/exporter';
import { testConnection, isAIConfigured } from '../lib/ai';
import { fetchServerInfo, type ServerInfo } from '../lib/server';
import type { AISettings } from '../lib/types';
import { copyText, fmtPercent } from '../lib/utils';
import { isAndroidApp, isStaticWebApp } from '../lib/pwa';
import { toast } from '../lib/toast';

const PRESETS: Array<{ id: string; label: string; baseUrl: string; model: string; hint: string }> = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', hint: '国内可直连，OpenAI 兼容' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', hint: '需要可访问的网络' },
  { id: 'ollama', label: 'Ollama / 本地', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b', hint: '本地模型，不需要密钥' },
  { id: 'custom', label: '自定义', baseUrl: '', model: '', hint: '任意 OpenAI 兼容接口' },
];

export function SettingsPage() {
  const state = useAppStore();
  const navigate = useNavigate();
  const [ai, setAi] = useState<AISettings>(state.settings.ai);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(getStore().serverInfo);
  const [qrUrl, setQrUrl] = useState('');
  const [qrLoading, setQrLoading] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const serverMode = getStore().isServerMode();
  const androidApp = !serverMode && isAndroidApp();
  const staticWeb = !serverMode && !androidApp && isStaticWebApp();
  const pairUrl = serverInfo?.pairToken && serverInfo.lanUrls[0]
    ? `${serverInfo.lanUrls[0]}/?token=${encodeURIComponent(serverInfo.pairToken)}`
    : '';

  useEffect(() => {
    setAi(state.settings.ai);
  }, [state.settings.ai]);

  useEffect(() => {
    if (!serverMode) return;
    let alive = true;
    setQrLoading(true);
    void fetchServerInfo().then((info) => {
      if (!alive || !info) return;
      setServerInfo(info);
      getStore().setServerInfo(info);
      const nextPairUrl = info.pairToken && info.lanUrls[0]
        ? `${info.lanUrls[0]}/?token=${encodeURIComponent(info.pairToken)}`
        : '';
      if (!nextPairUrl) return;
      void QRCode.toDataURL(nextPairUrl, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#1c2a25', light: '#fbf8f0' },
      }).then((url) => { if (alive) setQrUrl(url); }).catch(() => undefined);
    }).finally(() => { if (alive) setQrLoading(false); });
    return () => { alive = false; };
  }, [serverMode]);

  const update = (patch: Partial<typeof state.settings>) => getStore().updateSettings(patch);
  const sampleCount = state.sources.filter((source) => source.tags.includes('示例') || source.id.startsWith('src_seed_')).length;
  const storageBytes = new Blob([JSON.stringify(state)]).size;
  const storagePercent = Math.min(100, (storageBytes / (5 * 1024 * 1024)) * 100);
  const hasKey = Boolean(ai.apiKey.trim());

  const saveAI = () => {
    const normalized = {
      ...ai,
      baseUrl: ai.baseUrl.trim(),
      model: ai.model.trim(),
      apiKey: ai.apiKey.trim(),
    };
    getStore().updateSettings({ ai: normalized });
    setAi(normalized);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
    toast('AI 设置已保存在本机。', 'success');
  };

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    const result = await testConnection({ ...ai, enabled: true });
    setTestResult(result);
    setTesting(false);
  };

  const applyPreset = (preset: typeof PRESETS[number]) => {
    setAi((current) => ({
      ...current,
      baseUrl: preset.baseUrl || current.baseUrl,
      model: preset.model || current.model,
      enabled: preset.id === 'custom' ? current.enabled : true,
    }));
    setTestResult(null);
  };

  const importBackup = async (file: File) => {
    try {
      const text = await file.text();
      getStore().importJSON(text);
      toast('备份已恢复。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '备份文件无法读取。', 'error');
    }
  };

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <p className="eyebrow"><SettingsIcon size={14} /> 设置</p>
          <h1>把工具调成你的节奏。</h1>
          <p className="page-sub">
            {serverMode
              ? '资料、卡片、复习记录和对话保存在你的电脑上。手机可以在同一 Wi-Fi 下共享这份数据。'
              : androidApp
                ? '资料、卡片、复习记录和对话保存在这台 Android 设备上。'
                : staticWeb
                  ? '资料、卡片、复习记录和对话保存在这台设备上。安装到主屏幕后，电脑关机也能继续学习。'
                  : '资料、卡片、复习记录和对话保存在当前浏览器里。'}
          </p>
        </div>
      </header>

      <div className="settings-grid">
        <section className="panel settings-panel">
          <div className="settings-head"><div><p className="eyebrow">个人</p><h2>称呼与目标</h2></div></div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="display-name">怎么称呼你</label>
              <input id="display-name" value={state.settings.displayName} onChange={(event) => update({ displayName: event.target.value })} placeholder="可选" />
            </div>
            <div className="field">
              <label htmlFor="theme">阅读主题</label>
              <div className="theme-toggle-row">
                <button type="button" className={state.settings.theme === 'paper' ? 'active' : ''} onClick={() => update({ theme: 'paper' })}><Sun size={15} /> 纸感</button>
                <button type="button" className={state.settings.theme === 'night' ? 'active' : ''} onClick={() => update({ theme: 'night' })}><Moon size={15} /> 夜读</button>
              </div>
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="exam-title">目标名称</label>
              <input id="exam-title" value={state.settings.examTitle} onChange={(event) => update({ examTitle: event.target.value })} placeholder="例如：期末考试 / 证书考试" />
            </div>
            <div className="field">
              <label htmlFor="exam-date">目标日期</label>
              <input
                id="exam-date"
                type="date"
                value={state.settings.examDate ?? ''}
                onChange={(event) => update({ examDate: event.target.value || null })}
              />
            </div>
          </div>
          <p className="field-hint">设置日期后，今日页会根据剩余天数计算每天建议新学的卡片数。</p>
        </section>

        <section className="panel settings-panel">
          <div className="settings-head"><div><p className="eyebrow">节奏</p><h2>每天学多少</h2></div></div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="new-limit">每日新卡上限 <strong>{state.settings.dailyNewLimit}</strong></label>
              <input
                id="new-limit"
                type="range"
                min={0}
                max={60}
                step={5}
                value={state.settings.dailyNewLimit}
                onChange={(event) => update({ dailyNewLimit: Number(event.target.value) })}
              />
            </div>
            <div className="field">
              <label htmlFor="review-limit">每日复习上限 <strong>{state.settings.dailyReviewLimit}</strong></label>
              <input
                id="review-limit"
                type="range"
                min={20}
                max={300}
                step={10}
                value={state.settings.dailyReviewLimit}
                onChange={(event) => update({ dailyReviewLimit: Number(event.target.value) })}
              />
            </div>
          </div>
          <div className="settings-note">
            <Brain size={16} />
            <p>刚开始建议新卡不超过 20 张。真正占时间的是后续复习，不是“今天看完了多少”。</p>
          </div>
        </section>

        <CloudSyncPanel />
        <CloudAuditPanel />

        {staticWeb && <InstallCard />}

        {(serverMode || (!staticWeb && !androidApp)) && <section className="panel settings-panel server-panel">
          <div className="settings-head">
            <div>
              <p className="eyebrow"><Smartphone size={14} /> 手机访问</p>
              <h2>扫一扫，把问渠带到手机上。</h2>
            </div>
            <span className={serverMode ? 'status-pill on' : 'status-pill'}>{serverMode ? '局域网服务已开启' : '浏览器本地模式'}</span>
          </div>
          {serverMode ? (
            <div className="server-access">
              <div className="server-qr">
                {qrUrl ? <img src={qrUrl} alt="手机配对二维码" /> : qrLoading ? <LoaderCircle size={30} className="spin" /> : <QrCode size={34} />}
                <span>{qrUrl ? '用手机相机或浏览器扫码' : pairUrl ? '二维码生成中…' : '此设备已完成配对'}</span>
              </div>
              <div className="server-access-copy">
                <p className="settings-lede">手机和电脑连接同一个 Wi-Fi，扫码后会打开同一份资料库。复习、追问和资料修改都会实时写回电脑。</p>
                <div className="pair-url">
                  <span>{serverInfo?.lanUrls[0] ?? '正在检测局域网地址…'}</span>
                  {pairUrl && (
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="复制手机访问地址"
                      onClick={() => copyText(pairUrl).then(() => toast('手机访问地址已复制。', 'success')).catch(() => toast('复制失败。', 'error'))}
                    >
                      <Copy size={14} />
                    </button>
                  )}
                </div>
                {serverInfo && serverInfo.lanUrls.length > 1 && (
                  <div className="lan-list">
                    {serverInfo.lanUrls.slice(1).map((url) => <span key={url}>{url}</span>)}
                  </div>
                )}
                <ul className="server-notes">
                  <li>电脑上的问渠需要保持运行；关掉后手机只能打开上次缓存。</li>
                  <li>二维码里包含访问令牌，只给信任的设备看。</li>
                  <li>第一次启动如果 Windows 防火墙弹窗，请允许「专用网络」。</li>
                  <li>在手机浏览器里选择「添加到主屏幕」，可以像 App 一样打开。</li>
                </ul>
                <div className="server-actions">
                  <Button variant="secondary" size="sm" icon={<RefreshCw size={14} />} onClick={() => window.location.reload()}>刷新地址</Button>
                  <span>{serverInfo ? `端口 ${serverInfo.port} · 数据版本 ${serverInfo.revision}` : '正在读取服务信息'}</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="server-local">
              <Smartphone size={22} />
              <div>
                <strong>手机访问会在桌面版里出现</strong>
                <p>当前是浏览器本地模式，数据只在当前浏览器里。双击桌面上的问渠，启动后在「设置 → 手机访问」扫码即可。</p>
              </div>
            </div>
          )}
        </section>}

        <section className="panel settings-panel ai-settings">
          <div className="settings-head">
            <div>
              <p className="eyebrow"><Sparkles size={14} /> AI 导师</p>
              <h2>接入一个 OpenAI 兼容模型</h2>
            </div>
            <span className={isAIConfigured(state.settings.ai) ? 'status-pill on' : 'status-pill'}>{isAIConfigured(state.settings.ai) ? '已配置' : '未配置'}</span>
          </div>
          <p className="settings-lede">接入后，AI 可以直接回答追问、生成更偏理解的问题，并对照你的自由回答。密钥只保存在本机数据中，不会上传到任何云端；手机和桌面各自保存这份设置。</p>

          <div className="preset-grid">
            {PRESETS.map((preset) => (
              <button type="button" key={preset.id} className={ai.baseUrl === preset.baseUrl && preset.baseUrl ? 'active' : ''} onClick={() => applyPreset(preset)}>
                <strong>{preset.label}</strong>
                <small>{preset.hint}</small>
              </button>
            ))}
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="ai-base">API 地址</label>
              <input id="ai-base" value={ai.baseUrl} onChange={(event) => setAi((current) => ({ ...current, baseUrl: event.target.value }))} placeholder="https://api.deepseek.com" />
            </div>
            <div className="field">
              <label htmlFor="ai-model">模型名</label>
              <input id="ai-model" value={ai.model} onChange={(event) => setAi((current) => ({ ...current, model: event.target.value }))} placeholder="deepseek-flash" />
            </div>
          </div>
          <div className="field">
            <label htmlFor="ai-key"><KeyRound size={13} /> API Key <small>本地模型可以留空</small></label>
            <div className="input-with-action">
              <input id="ai-key" type={showKey ? 'text' : 'password'} value={ai.apiKey} onChange={(event) => setAi((current) => ({ ...current, apiKey: event.target.value }))} placeholder="sk-…" autoComplete="off" spellCheck={false} />
              <button type="button" className="icon-btn" onClick={() => setShowKey((value) => !value)} aria-label={showKey ? '隐藏密钥' : '显示密钥'}>{showKey ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </div>
          </div>

          <div className="ai-actions">
            <label className="switch-line">
              <input type="checkbox" checked={ai.enabled} onChange={(event) => setAi((current) => ({ ...current, enabled: event.target.checked }))} />
              <span className="switch-track" />
              <span>启用 AI 导师</span>
            </label>
            <label className="check-line">
              <input type="checkbox" checked={ai.gradeWithAI} onChange={(event) => setAi((current) => ({ ...current, gradeWithAI: event.target.checked }))} />
              <span>允许 AI 对照自由回答</span>
            </label>
            <div className="ai-action-buttons">
              <Button variant="secondary" size="sm" icon={testing ? <LoaderCircle size={14} className="spin" /> : <TestTube2 size={14} />} onClick={runTest} disabled={testing || !ai.baseUrl || !ai.model}>测试连接</Button>
              <Button variant="primary" size="sm" icon={saved ? <Check size={14} /> : <Server size={14} />} onClick={saveAI}>保存设置</Button>
            </div>
          </div>

          {testResult && (
            <div className={testResult.ok ? 'test-result ok' : 'test-result error'}>
              {testResult.ok ? <Wifi size={15} /> : <AlertTriangle size={15} />}
              <span>{testResult.message}</span>
            </div>
          )}

          {!hasKey && ai.baseUrl && !/localhost|127\.0\.0\.1/.test(ai.baseUrl) && (
            <p className="settings-warning"><AlertTriangle size={14} /> 云端接口通常需要 API Key。没有密钥的请求会被拒绝。</p>
          )}
          <p className="settings-warning"><ShieldCheck size={14} /> DeepSeek 已经验证支持浏览器直连；OpenAI 等端点可能受 CORS 限制。连接失败时换用 DeepSeek / OpenRouter，或使用本地 Ollama。</p>
        </section>

        <section className="panel settings-panel">
          <div className="settings-head"><div><p className="eyebrow"><Database size={14} /> 数据</p><h2>你的数据，你带走</h2></div></div>
          <div className="data-summary">
            <div><strong>{state.sources.length}</strong><span>资料</span></div>
            <div><strong>{state.cards.length}</strong><span>卡片</span></div>
            <div><strong>{state.reviews.length}</strong><span>复习记录</span></div>
            <div><strong>{state.chats.length}</strong><span>追问</span></div>
          </div>
          <div className="storage-mode">
            <span className={serverMode ? 'dot dot-jade' : 'dot dot-amber'} />
            {serverMode ? '桌面服务 + 局域网共享' : androidApp ? 'Android 本地数据' : staticWeb ? '本机离线数据（PWA）' : '浏览器本地缓存'}
            {serverMode && <small>手机端通过同一 Wi-Fi 读写这份数据</small>}
            {!serverMode && !androidApp && staticWeb && <small>手机与桌面各自保存；用导出备份迁移</small>}
            {androidApp && <small>数据保存在这台手机；用导出备份迁移</small>}
          </div>
          <div className="storage-meter">
            <div><span>本地存储</span><span>{(storageBytes / 1024).toFixed(0)} KB / 约 5 MB</span></div>
            <div className="progress-track"><i style={{ width: `${storagePercent}%` }} /></div>
          </div>
          <div className="data-actions">
            <Button variant="secondary" size="sm" icon={<FileJson size={15} />} onClick={() => { exportBackup(state); toast('完整备份已导出。', 'success'); }}>导出完整备份</Button>
            <Button variant="secondary" size="sm" icon={<FolderArchive size={15} />} onClick={async () => { await exportMarkdownZip(state); toast('Markdown 与数据已打包导出。', 'success'); }}>导出 Markdown 包</Button>
            <Button variant="secondary" size="sm" icon={<Download size={15} />} onClick={() => { exportReviewsCsv(state); toast('复习记录 CSV 已导出。', 'success'); }}>导出复习 CSV</Button>
            <Button variant="secondary" size="sm" icon={<Upload size={15} />} onClick={() => importRef.current?.click()}>从备份恢复</Button>
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                if (!window.confirm('恢复备份会覆盖当前所有资料、卡片和复习记录。继续？')) return;
                void importBackup(file);
              }}
            />
          </div>
          <p className="settings-warning"><ShieldCheck size={14} /> 导出文件包含你的资料、卡片、复习记录和对话。请妥善保管。</p>
        </section>

        <section className="panel settings-panel danger-panel">
          <div className="settings-head"><div><p className="eyebrow"><AlertTriangle size={14} /> 谨慎操作</p><h2>清理与重置</h2></div></div>
          <div className="danger-actions">
            <div>
              <strong>删除示例内容</strong>
              <p>只移除「学习科学」示例资料及卡片，保留你自己的内容。</p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              icon={<Trash2 size={14} />}
              disabled={sampleCount === 0}
              onClick={() => {
                if (!window.confirm('删除示例资料和卡片？')) return;
                getStore().removeSampleData();
                toast('示例内容已删除。', 'success');
              }}
            >
              删除示例
            </Button>
          </div>
          <div className="danger-actions">
            <div>
              <strong>清空所有内容</strong>
              <p>移除资料、卡片、复习记录和对话，保留设置。此操作不可撤销。</p>
            </div>
            <Button
              variant="danger"
              size="sm"
              icon={<Trash2 size={14} />}
              onClick={() => {
                if (!window.confirm('清空所有资料、卡片、复习记录和对话？此操作不可撤销。')) return;
                getStore().clearContent();
                toast('所有内容已清空。', 'info');
              }}
            >
              清空内容
            </Button>
          </div>
          <div className="danger-actions">
            <div>
              <strong>恢复示例并重置</strong>
              <p>用初始示例内容覆盖全部数据，适合重新体验。</p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} />}
              onClick={() => {
                if (!window.confirm('恢复示例会覆盖所有数据。继续？')) return;
                getStore().resetWithSeed();
                toast('已恢复示例。', 'success');
              }}
            >
              恢复示例
            </Button>
          </div>
        </section>

        <section className="panel settings-panel about-panel">
          <div className="settings-head"><div><p className="eyebrow"><HelpCircle size={14} /> 关于</p><h2>问渠 v0.2</h2></div></div>
          <p>名字取自朱熹《观书有感》：“问渠那得清如许？为有源头活水来。” 学习不是把水灌满，而是让源头持续流动。</p>
          <div className="about-facts">
            <div><span>记忆调度</span><strong>FSRS-6 · 目标保持率 90%</strong></div>
            <div><span>数据位置</span><strong>{serverMode ? '桌面端数据目录 + 手机缓存' : '本机浏览器 localStorage'}</strong></div>
            <div><span>设计借鉴</span><Link to="/science">Obsidian · Anki · RemNote · Traverse · SuperMemo</Link></div>
            <div><span>快捷键</span><strong>⌘/Ctrl + K 搜索 · 1–4 评分 · Ctrl + Enter 提交</strong></div>
          </div>
          <div className="about-links">
            <Link to="/science">阅读学习科学 <Sparkles size={13} /></Link>
            <a href="https://github.com/open-spaced-repetition/fsrs4anki" target="_blank" rel="noreferrer">FSRS 项目 <ArrowRight size={13} /></a>
          </div>
        </section>

        <section className="panel settings-panel shortcuts-panel">
          <div className="settings-head"><div><p className="eyebrow"><Keyboard size={14} /> 快捷操作</p><h2>少用鼠标，多一点提取。</h2></div></div>
          <div className="shortcut-list">
            <div><kbd>⌘</kbd><kbd>K</kbd><span>随时搜索资料、概念或跳转页面</span></div>
            <div><kbd>Ctrl</kbd><kbd>Enter</kbd><span>提交当前回答，进入答案反馈</span></div>
            <div><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd><kbd>4</kbd><span>评分：忘记 / 有点难 / 想起来 / 太简单</span></div>
            <div><kbd>Enter</kbd><span>在导师对话里发送消息</span></div>
            <div><kbd>Shift</kbd><kbd>Enter</kbd><span>在导师对话里换行</span></div>
          </div>
          <div className="settings-note">
            <Sparkles size={16} />
            <p>建议每天先做完到期卡，再学少量新卡。少量、频繁、可坚持，比一次刷很多更接近记忆的规律。</p>
          </div>
        </section>
      </div>
    </div>
  );
}


