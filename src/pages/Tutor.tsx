import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  Copy,
  LoaderCircle,
  MessageCircle,
  Plus,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Markdown } from '../components/Markdown';
import { getStore, useAppStore } from '../lib/store';
import { getConcept, getSource } from '../lib/selectors';
import { buildTutorContext, isAIConfigured, localTutorReply, streamCompletion } from '../lib/ai';
import type { Card, Citation, Concept, Source, ChatMessage } from '../lib/types';
import { cn, copyText, fmtRelativeTime, truncate, uid } from '../lib/utils';
import { toast } from '../lib/toast';

const SUGGESTIONS = [
  '为什么这个结论成立？',
  '用一个更简单的类比解释一下',
  '我答错了，帮我找出混淆点',
  '给我一道检验理解的新题',
];

export function TutorPage() {
  const state = useAppStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => searchParams.get('thread'));
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const consumedQuery = useRef('');

  const urlCard = state.cards.find((card) => card.id === searchParams.get('card'));
  const urlConcept = getConcept(state, searchParams.get('concept') ?? undefined);
  const urlSource = getSource(state, searchParams.get('source') ?? undefined) ?? (urlConcept ? getSource(state, urlConcept.sourceId) : undefined);
  const activeThread = activeThreadId ? state.chats.find((thread) => thread.id === activeThreadId) : undefined;
  const contextCard = activeThread
    ? state.cards.find((card) => card.id === activeThread.contextCardId)
    : urlCard;
  const contextSource = activeThread
    ? getSource(state, activeThread.contextSourceId) ?? getSource(state, contextCard?.sourceId)
    : urlSource ?? getSource(state, urlCard?.sourceId);
  const contextConcept = activeThread
    ? state.concepts.find((concept) => concept.id === contextCard?.conceptId)
    : urlConcept ?? (contextCard ? state.concepts.find((concept) => concept.id === contextCard.conceptId) : undefined);
  const focusCardId = contextCard?.id ?? undefined;
  const focusSourceId = contextSource?.id ?? undefined;
  const hasAI = isAIConfigured(state.settings.ai);
  const messages = activeThread?.messages ?? [];

  const title = contextConcept?.name ?? contextSource?.title ?? '全部资料';

  useEffect(() => {
    const element = messagesRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, [messages.length, messages[messages.length - 1]?.content, streaming]);

  useEffect(() => {
    const q = searchParams.get('q') ?? '';
    if (!q) {
      consumedQuery.current = '';
      return;
    }
    if (consumedQuery.current === q) return;
    consumedQuery.current = q;
    const next = new URLSearchParams(searchParams);
    next.delete('q');
    setSearchParams(next, { replace: true });
    void ask(q);
    // ask intentionally uses the context captured on this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, setSearchParams]);

  useEffect(() => () => abortRef.current?.abort(), []);

  function startNew(clearContext = false) {
    abortRef.current?.abort();
    setStreaming(false);
    setActiveThreadId(null);
    setInput('');
    const next = new URLSearchParams(searchParams);
    next.delete('thread');
    next.delete('q');
    if (clearContext) {
      next.delete('card');
      next.delete('concept');
      next.delete('source');
    }
    setSearchParams(next, { replace: true });
    window.setTimeout(() => inputRef.current?.focus(), 30);
  }

  async function ask(question: string) {
    const text = question.trim();
    if (!text || streaming) return;
    setInput('');
    let threadId = activeThreadId;
    if (!threadId) {
      const thread = getStore().createThread({
        contextCardId: contextCard?.id,
        contextSourceId: contextSource?.id,
        title: truncate(text, 28),
      });
      threadId = thread.id;
      setActiveThreadId(thread.id);
    }
    const userMessage: ChatMessage = {
      id: uid(),
      role: 'user',
      content: text,
      at: new Date().toISOString(),
    };
    getStore().appendChatMessage(threadId, userMessage);

    if (!hasAI) {
      const local = localTutorReply(getStore().getSnapshot(), text, focusCardId, focusSourceId);
      getStore().appendChatMessage(threadId, {
        id: uid(),
        role: 'assistant',
        content: local.content,
        at: new Date().toISOString(),
        citations: local.citations,
        local: true,
      });
      window.setTimeout(() => inputRef.current?.focus(), 30);
      return;
    }

    const assistantId = uid();
    getStore().appendChatMessage(threadId, {
      id: assistantId,
      role: 'assistant',
      content: '',
      at: new Date().toISOString(),
      citations: [],
    });
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const snapshot = getStore().getSnapshot();
    const built = buildTutorContext(snapshot, text, focusCardId, focusSourceId);
    const system = `你是「问渠」的私人学习导师。你的任务不是替用户背答案，而是让他真正理解。

原则：
1. 先用清晰的结构直接回答问题，再给一个类比或具体例子，最后提出 1 个检验理解的问题。
2. 优先使用下面提供的用户资料。引用资料时写成《资料名》。
3. 资料没有直接答案时，可以补充通用知识，但要明确标注「补充」；不确定就说不确定，不要编造。
4. 用中文回答，简洁、具体，避免空泛鼓励。数学公式用 Markdown。
5. 如果用户的问题很模糊，先给出最可能的解释并回答，再问一个澄清问题。

用户资料上下文：
${built.context || '（没有检索到相关段落）'}`;
    const history = (snapshot.chats.find((thread) => thread.id === threadId)?.messages ?? [])
      .filter((message) => message.content.trim())
      .slice(-10)
      .map((message) => ({ role: message.role, content: message.content }));
    const requestMessages = [
      { role: 'system' as const, content: system },
      ...history.map((message) => ({ role: message.role as 'user' | 'assistant', content: message.content })),
    ];

    let buffer = '';
    let lastFlush = 0;
    try {
      for await (const chunk of streamCompletion(state.settings.ai, requestMessages, { signal: controller.signal, maxTokens: 2200 })) {
        buffer += chunk;
        const now = Date.now();
        if (now - lastFlush > 70) {
          getStore().updateChatMessage(threadId, assistantId, buffer);
          lastFlush = now;
        }
      }
      getStore().updateChatMessage(threadId, assistantId, buffer || '模型没有返回内容。', {
        citations: built.citations,
        error: !buffer,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        getStore().updateChatMessage(threadId, assistantId, buffer || '（已停止）', { citations: built.citations });
      } else {
        const message = error instanceof Error ? error.message : 'AI 请求失败。';
        getStore().updateChatMessage(threadId, assistantId, `${buffer ? `${buffer}\n\n` : ''}⚠️ ${message}`, {
          error: true,
          citations: built.citations,
        });
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }

  async function copyPrompt(question: string) {
    const context = buildTutorContext(getStore().getSnapshot(), question || '请解释这个概念', focusCardId, focusSourceId).context;
    const prompt = `我在用「问渠」学习，遇到一个不懂的地方，想请你刨根问底地教我。\n\n${context ? `【我的资料上下文】\n${context}\n\n` : ''}【我的问题】\n${question || '请先帮我梳理这个概念的来龙去脉。'}\n\n请先直接回答，再用类比或例子解释；最后追问我一个能检验理解的问题。`;
    try {
      await copyText(prompt);
      toast('追问包已复制，可以粘贴到 DeepSeek Harness 里继续问。', 'success');
    } catch {
      toast('无法访问剪贴板，请手动复制。', 'error');
    }
  }

  const headerContext = contextCard ? (
    <>正在追问：<strong>{contextConcept?.name ?? '这张卡'}</strong><span>{truncate(contextCard.prompt, 46)}</span></>
  ) : contextSource ? (
    <>基于资料：<strong>{contextSource.title}</strong></>
  ) : (
    <>基于全部资料检索</>
  );

  return (
    <div className="page tutor-page">
      <header className="page-head tutor-head">
        <div>
          <p className="eyebrow"><Sparkles size={14} /> 追问导师</p>
          <h1>问到底，才算学会。</h1>
          <p className="page-sub">从资料出发，拆开一个概念，举一个例子，再追一个“为什么”。所有对话都留在本机。</p>
        </div>
        <div className="head-actions">
          <Button variant="secondary" icon={<Copy size={15} />} onClick={() => copyPrompt(input)}>复制追问包</Button>
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => startNew()}>新追问</Button>
        </div>
      </header>

      <div className="tutor-layout">
        <aside className="thread-panel">
          <div className="thread-panel-head">
            <span>追问记录</span>
            <button type="button" className="icon-btn" onClick={() => startNew()} aria-label="新建追问"><Plus size={16} /></button>
          </div>
          <div className="thread-list">
            {state.chats.length === 0 && <p className="panel-empty">还没有追问。从一个真正卡住你的问题开始。</p>}
            {state.chats.map((thread) => {
              const last = thread.messages[thread.messages.length - 1];
              return (
                <div key={thread.id} className={cn('thread-item', activeThreadId === thread.id && 'active')}>
                  <button
                    type="button"
                    className="thread-select"
                    onClick={() => {
                      setActiveThreadId(thread.id);
                      setInput('');
                      const next = new URLSearchParams(searchParams);
                      next.set('thread', thread.id);
                      next.delete('q');
                      setSearchParams(next, { replace: true });
                    }}
                  >
                    <span className="thread-dot" />
                    <span className="thread-copy">
                      <strong>{thread.title}</strong>
                      <small>{last ? truncate(last.content, 42) : '还没有消息'}</small>
                      <time>{fmtRelativeTime(thread.updatedAt)}</time>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="thread-delete"
                    aria-label="删除追问"
                    onClick={() => {
                      if (!window.confirm('删除这条追问记录？')) return;
                      getStore().deleteThread(thread.id);
                      if (activeThreadId === thread.id) setActiveThreadId(null);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="thread-mode">
            <span className={hasAI ? 'mode-ai' : 'mode-local'}>
              {hasAI ? <><Sparkles size={13} /> AI 导师 · {state.settings.ai.model}</> : <><MessageCircle size={13} /> 本地引导模式</>}
            </span>
            <button type="button" onClick={() => navigate('/settings')} aria-label="打开导师设置"><Settings size={14} /></button>
          </div>
        </aside>

        <section className="chat-panel">
          <div className="chat-context">
            <div>
              <span className="context-mark"><Sparkles size={14} /></span>
              <span>{headerContext}</span>
            </div>
            <div className="chat-context-actions">
              {contextCard && <Link to={`/study?card=${contextCard.id}`}>回到题目 <ChevronRight size={13} /></Link>}
              {(contextCard || contextSource) && <button type="button" className="icon-btn" onClick={() => startNew(true)} aria-label="清除当前上下文"><X size={14} /></button>}
            </div>
          </div>

          <div className="chat-messages" ref={messagesRef}>
            {messages.length === 0 ? (
              <div className="chat-welcome">
                <div className="chat-welcome-mark"><Sparkles size={25} /></div>
                <h2>把“不懂”具体化。</h2>
                <p>{contextCard ? `关于「${contextConcept?.name ?? '这道题'}」，你可以从任何一个卡住的地方开始。` : '先问一个具体问题：为什么、怎么用、和什么容易混淆。'}</p>
                <div className="suggestion-grid">
                  {SUGGESTIONS.map((suggestion) => (
                    <button type="button" key={suggestion} onClick={() => ask(suggestion)}>
                      <span>{suggestion}</span>
                      <ArrowRight size={14} />
                    </button>
                  ))}
                </div>
                {!hasAI && (
                  <div className="local-note">
                    <p><strong>当前是本地引导模式。</strong>我会从你的资料中找相关段落，并拆成可以继续追问的问题；不会假装给出资料里没有的结论。</p>
                    <Button variant="secondary" size="sm" icon={<Settings size={14} />} onClick={() => navigate('/settings')}>接入 AI 导师</Button>
                  </div>
                )}
              </div>
            ) : (
              messages.map((message) => (
                <div key={message.id} className={cn('chat-message', message.role, message.error && 'message-error')}>
                  {message.role === 'assistant' && <div className="assistant-mark"><Sparkles size={15} /></div>}
                  <div className="message-body">
                    {message.role === 'user' ? (
                      <p className="user-text">{message.content}</p>
                    ) : message.content ? (
                      <Markdown>{message.content}</Markdown>
                    ) : (
                      <div className="typing"><i /><i /><i /></div>
                    )}
                    {message.role === 'assistant' && message.content && (
                      <div className="message-foot">
                        <span>{message.local ? '本地引导' : state.settings.ai.model}</span>
                        <div>
                          <button type="button" className="message-copy" onClick={() => copyText(message.content).then(() => toast('已复制。', 'success')).catch(() => toast('复制失败。', 'error'))} aria-label="复制回答">
                            <Copy size={13} />
                          </button>
                          {message.local && <button type="button" className="message-copy" onClick={() => copyPrompt('请基于上面的资料继续解释，并举一个例子。')}>复制追问包</button>}
                        </div>
                      </div>
                    )}
                    {message.citations && message.citations.length > 0 && (
                      <div className="citation-row">
                        {message.citations.map((citation) => (
                          <Link key={`${message.id}-${citation.sourceTitle}`} to={citation.sourceId ? `/library/${citation.sourceId}` : '/library'} className="citation-chip">
                            <BookOpen size={12} /> 《{citation.sourceTitle}》
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {messages.length > 0 && !hasAI && (
            <div className="local-cta">
              <span>想直接得到答案？接入 AI，或把追问包带走。</span>
              <button type="button" onClick={() => copyPrompt(input || '请继续解释这个问题')}>复制追问包 <Copy size={13} /></button>
              <button type="button" onClick={() => navigate('/settings')}>去设置 <ChevronRight size={13} /></button>
            </div>
          )}

          <div className="composer">
            <div className="composer-context">
              <span>{contextCard ? `上下文：${contextConcept?.name ?? '这张卡'}` : contextSource ? `上下文：${contextSource.title}` : '上下文：全部资料'}</span>
              {(contextCard || contextSource) && <button type="button" onClick={() => startNew(true)}>清除</button>}
            </div>
            <div className="composer-row">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder={hasAI ? '问一个具体问题，例如：为什么间隔重复有效？' : '问一个具体问题。本地模式会检索资料，并帮你拆解。'}
                rows={2}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void ask(input);
                  }
                }}
                disabled={streaming}
              />
              {streaming ? (
                <button type="button" className="send-btn stop" onClick={() => abortRef.current?.abort()} aria-label="停止生成">
                  <Square size={16} />
                </button>
              ) : (
                <button type="button" className="send-btn" onClick={() => ask(input)} disabled={!input.trim()} aria-label="发送">
                  <Send size={17} />
                </button>
              )}
            </div>
            <div className="composer-hint">
              <span><kbd>Enter</kbd> 发送 · <kbd>Shift</kbd> + <kbd>Enter</kbd> 换行</span>
              <button type="button" onClick={() => copyPrompt(input)}><Copy size={12} /> 复制追问包给 DSH</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}


