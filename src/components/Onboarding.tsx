import { useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Brain, ShieldCheck, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { getStore, useAppStore } from '../lib/store';
import { Button } from './Button';

export function Onboarding() {
  const state = useAppStore();
  const navigate = useNavigate();

  if (state.settings.onboarded) return null;

  const finish = (path: string) => {
    getStore().updateSettings({ onboarded: true });
    navigate(path);
  };

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-label="欢迎使用问渠">
      <div className="onboarding-top">
        <div className="brand-lockup">
          <img src="/icon.svg" alt="" className="brand-mark" />
          <div>
            <strong>问渠</strong>
            <span>WENQU · 个人学习引擎</span>
          </div>
        </div>
        <button type="button" className="icon-btn onboarding-close" onClick={() => finish('/today')} aria-label="关闭欢迎页">
          <X size={19} />
        </button>
      </div>

      <div className="onboarding-grid">
        <section className="onboarding-hero">
          <p className="eyebrow"><Sparkles size={14} /> 先提取，再看答案</p>
          <h1>把资料变成问题，<br />把问题变成<span>长久记忆</span>。</h1>
          <p className="onboarding-lede">
            问渠把笔记、PDF 和 Obsidian 资料提炼成原子问题，用 FSRS 记忆曲线安排复习。
            每道题都先让你回忆，再揭示答案；不懂的地方，随时追问。
          </p>
          <blockquote>
            “问渠那得清如许？为有源头活水来。”
            <cite>—— 朱熹《观书有感》</cite>
          </blockquote>
          <div className="onboarding-trust">
            <span><ShieldCheck size={15} /> 数据只保存在本机浏览器</span>
            <span>无需注册 · 可离线 · 可导出</span>
          </div>
        </section>

        <section className="onboarding-card">
          <div className="onboarding-sample">
            <div className="sample-tag">已为你准备</div>
            <h2>学习科学 · 示例卡组</h2>
            <p>20 张关于检索、间隔、交错与元认知的卡片。你可以先体验完整闭环，再换成自己的资料。</p>
            <div className="sample-stats">
              <span><BookOpen size={14} /> 2 篇资料</span>
              <span><Brain size={14} /> 8 个概念</span>
              <span><Sparkles size={14} /> 20 道题</span>
            </div>
          </div>

          <ol className="onboarding-steps">
            <li>
              <span className="step-no">01</span>
              <div>
                <strong>收进来</strong>
                <p>粘贴笔记，或导入 Markdown、PDF、DOCX、Obsidian 文件夹。</p>
              </div>
            </li>
            <li>
              <span className="step-no">02</span>
              <div>
                <strong>炼出来</strong>
                <p>本地规则先提炼；接入 AI 后，可以生成更偏理解与迁移的问题。</p>
              </div>
            </li>
            <li>
              <span className="step-no">03</span>
              <div>
                <strong>练到会</strong>
                <p>回忆 → 看答案 → 自评。FSRS 根据你的真实表现安排下一次。</p>
              </div>
            </li>
          </ol>

          <div className="onboarding-actions">
            <Button variant="primary" size="lg" full icon={<Sparkles size={17} />} onClick={() => finish('/today')}>
              从示例开始
              <ArrowRight size={16} />
            </Button>
            <Button variant="secondary" size="lg" full icon={<Upload size={17} />} onClick={() => finish('/library?import=1')}>
              导入我的第一份资料
            </Button>
          </div>
          <button
            type="button"
            className="onboarding-blank"
            onClick={() => {
              if (!window.confirm('清空示例内容，从空白资料库开始？此操作不可撤销。')) return;
              getStore().clearContent();
              getStore().updateSettings({ onboarded: true });
              navigate('/library?new=1');
            }}
          >
            <Trash2 size={13} /> 清空示例，从空白开始
          </button>
        </section>
      </div>

      <footer className="onboarding-foot">
        <span>问渠 · v0.2</span>
        <span>用提取练习，而不是重读，来学习。</span>
      </footer>
    </div>
  );
}
