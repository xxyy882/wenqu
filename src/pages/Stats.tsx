import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Brain,
  CalendarDays,
  ChartNoAxesColumn,
  Clock3,
  Download,
  Flame,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Heatmap } from '../components/Heatmap';
import { useAppStore } from '../lib/store';
import {
  getCalibration,
  getCardMastery,
  getConceptMastery,
  getDayStats,
  getForecast,
  getOverallStats,
  getRatingDistribution,
  getSourceCards,
  getSourceConcepts,
} from '../lib/selectors';
import { exportReviewsCsv } from '../lib/exporter';
import { fmtDateShort, fmtPercent, localDateKey } from '../lib/utils';
import type { Rating } from '../lib/types';

function ForecastChart() {
  const state = useAppStore();
  const forecast = useMemo(() => getForecast(state, 14), [state]);
  const max = Math.max(1, ...forecast.map((item) => item.count));
  return (
    <div className="forecast-chart">
      <div className="forecast-bars">
        {forecast.map((item, index) => (
          <div className="forecast-bar-wrap" key={item.key} title={`${fmtDateShort(item.date)} · ${item.count} 张到期`}>
            <span className="forecast-count">{item.count || ''}</span>
            <div className="forecast-bar" style={{ height: `${Math.max(3, (item.count / max) * 100)}%` }} data-today={index === 0} />
            <span className="forecast-label">{index === 0 ? '今天' : index % 2 === 1 ? fmtDateShort(item.date) : ''}</span>
          </div>
        ))}
      </div>
      <div className="chart-foot">
        <span><CalendarDays size={13} /> 接下来 14 天的到期量</span>
        <span>按当前记忆状态预测</span>
      </div>
    </div>
  );
}

function RetentionChart() {
  const state = useAppStore();
  const days = useMemo(() => getDayStats(state, 14), [state]);
  const max = Math.max(1, ...days.map((day) => day.reviews));
  return (
    <div className="retention-chart">
      <div className="retention-bars">
        {days.map((day, index) => {
          const accuracy = day.reviews ? day.correct / day.reviews : 0;
          return (
            <div className="retention-bar-wrap" key={day.key} title={`${fmtDateShort(day.date)} · ${day.reviews} 次提取 · 正确 ${day.correct} 次`}>
              <span className="retention-percent">{day.reviews ? `${Math.round(accuracy * 100)}%` : ''}</span>
              <div className="retention-track">
                <div className="retention-total" style={{ height: `${Math.max(4, (day.reviews / max) * 100)}%` }}>
                  <div className="retention-correct" style={{ height: `${day.reviews ? accuracy * 100 : 0}%` }} />
                </div>
              </div>
              <span className="retention-label">{index % 3 === 0 ? fmtDateShort(day.date) : ''}</span>
            </div>
          );
        })}
      </div>
      <div className="chart-foot">
        <span><span className="legend-swatch correct" /> 答对 <span className="legend-swatch total" /> 总提取</span>
        <span>只统计有作答的日子</span>
      </div>
    </div>
  );
}

function CalibrationChart() {
  const state = useAppStore();
  const calibration = useMemo(() => getCalibration(state), [state]);
  const hasData = calibration.some((item) => item.count > 0);
  if (!hasData) {
    return <p className="chart-empty">答题前选择“把握程度”，这里会显示你“以为会”和“真的会”的差距。</p>;
  }
  return (
    <div className="calibration">
      {calibration.map((item) => (
        <div className="calibration-row" key={item.level}>
          <span className={`confidence-label level-${item.level}`}>{item.label}</span>
          <div className="calibration-track">
            <div className="calibration-fill" data-level={item.level} style={{ width: `${item.accuracy * 100}%` }} />
            <span className="calibration-baseline" />
          </div>
          <strong>{item.count ? Math.round(item.accuracy * 100) : 0}%</strong>
          <small>{item.count} 次</small>
        </div>
      ))}
      <p className="chart-foot">虚线是 70% 参考线。高把握却低正确率，说明需要更多检索练习。</p>
    </div>
  );
}

function RatingChart() {
  const state = useAppStore();
  const distribution = useMemo(() => getRatingDistribution(state), [state]);
  const total = Object.values(distribution).reduce((sum, value) => sum + value, 0);
  const labels: Array<[Rating, string]> = [[1, '忘记了'], [2, '有点难'], [3, '想起来了'], [4, '太简单']];
  if (!total) return <p className="chart-empty">完成几次评分后，这里会显示你的回忆难度分布。</p>;
  return (
    <div className="rating-distribution">
      {labels.map(([rating, label]) => (
        <div className="distribution-row" key={rating}>
          <span className={`rating-dot rating-${rating}`} />
          <span>{label}</span>
          <div className="distribution-track"><i className={`rating-${rating}`} style={{ width: `${(distribution[rating] / total) * 100}%` }} /></div>
          <strong>{distribution[rating]}</strong>
          <small>{Math.round((distribution[rating] / total) * 100)}%</small>
        </div>
      ))}
    </div>
  );
}

export function StatsPage() {
  const state = useAppStore();
  const navigate = useNavigate();
  const stats = useMemo(() => getOverallStats(state), [state]);
  const sourceStats = useMemo(() => state.sources.map((source) => {
    const cards = getSourceCards(state, source.id).filter((card) => !card.suspended);
    const mastery = cards.length ? cards.reduce((sum, card) => sum + getCardMastery(card), 0) / cards.length : 0;
    const concepts = getSourceConcepts(state, source.id);
    const conceptMastery = concepts.length ? concepts.reduce((sum, concept) => sum + getConceptMastery(concept, state), 0) / concepts.length : 0;
    return { source, cards: cards.length, concepts: concepts.length, mastery, conceptMastery };
  }).sort((a, b) => b.cards - a.cards).slice(0, 8), [state]);
  const calibration = getCalibration(state);
  const forecast = useMemo(() => getForecast(state, 7), [state]);
  const distribution = getRatingDistribution(state);

  const insights = useMemo(() => {
    const list: Array<{ title: string; body: string; tone: 'jade' | 'amber' | 'red' }> = [];
    const high = calibration[2];
    if (high.count >= 5 && high.accuracy < 0.5) {
      list.push({
        title: '你可能在把“熟悉”当成“掌握”',
        body: `高把握时正确率只有 ${Math.round(high.accuracy * 100)}%。下次答题前先停两秒，试着不看选项说出答案。`,
        tone: 'amber',
      });
    }
    const totalRatings = Object.values(distribution).reduce((sum, value) => sum + value, 0);
    if (totalRatings > 10 && distribution[1] / totalRatings > 0.22) {
      list.push({
        title: '忘记率偏高，先把卡片拆小',
        body: '如果一张卡里同时有定义、条件和例子，答错时很难知道断在哪。把最常忘的那张卡拆成两张。',
        tone: 'red',
      });
    }
    const nextThree = forecast.slice(1, 4).reduce((sum, day) => sum + day.count, 0);
    if (nextThree > 20) {
      list.push({
        title: '未来三天会有一波到期',
        body: `接下来三天约有 ${nextThree} 张卡到期。每天提前处理一点，比堆到最后更轻松。`,
        tone: 'amber',
      });
    }
    if (stats.streak >= 3) {
      list.push({
        title: '间隔正在起作用',
        body: `你已经连续 ${stats.streak} 天做提取。保持小剂量、可持续的节奏，比一次刷很多更符合记忆规律。`,
        tone: 'jade',
      });
    }
    if (stats.mature > 0) {
      list.push({
        title: '有些记忆已经进入长间隔',
        body: `${stats.mature} 张卡的稳定度超过 21 天。它们不需要每天看，按计划回来即可。`,
        tone: 'jade',
      });
    }
    return list.slice(0, 3);
  }, [calibration, distribution, forecast, stats]);

  return (
    <div className="page stats-page">
      <header className="page-head">
        <div>
          <p className="eyebrow"><ChartNoAxesColumn size={14} /> 学习统计</p>
          <h1>看见积累，而不是焦虑。</h1>
          <p className="page-sub">这里记录的是提取行为，不是“学习时长”。真正的进步，发生在你把答案从记忆里取出来的时刻。</p>
        </div>
        <div className="head-actions">
          <Button variant="secondary" icon={<Download size={15} />} onClick={() => { exportReviewsCsv(state); }}>导出复习数据</Button>
          <Button variant="primary" onClick={() => navigate('/study')}>开始复习</Button>
        </div>
      </header>

      <section className="stats-kpis">
        <div className="stats-kpi"><span className="stat-icon jade"><Brain size={18} /></span><strong>{stats.totalReviews}</strong><span>总提取次数</span><small>{stats.studyDays} 个学习日</small></div>
        <div className="stats-kpi"><span className="stat-icon amber"><Target size={18} /></span><strong>{fmtPercent(stats.accuracy)}</strong><span>总答对率</span><small>按所有作答计算</small></div>
        <div className="stats-kpi"><span className="stat-icon red"><Flame size={18} /></span><strong>{stats.streak}</strong><span>连续天数</span><small>今天也算</small></div>
        <div className="stats-kpi"><span className="stat-icon ink"><Clock3 size={18} /></span><strong>{stats.minutes}</strong><span>累计分钟</span><small>{stats.mature} 张已进入长间隔</small></div>
      </section>

      {stats.totalReviews === 0 ? (
        <EmptyState
          icon={<ChartNoAxesColumn size={30} />}
          title="还没有可统计的提取"
          body="完成第一轮复习后，这里会出现热力图、保持率、校准和到期预测。"
          action={<Button variant="primary" onClick={() => navigate('/study')}>开始第一轮</Button>}
        />
      ) : (
        <>
          <div className="stats-grid stats-grid-top">
            <section className="panel chart-panel heat-wide">
              <div className="panel-head"><div><p className="eyebrow"><CalendarDays size={14} /> 复习热力</p><h2>不要追求连续，追求回来</h2></div></div>
              <Heatmap weeks={18} />
            </section>
            <section className="panel chart-panel">
              <div className="panel-head"><div><p className="eyebrow"><TrendingUp size={14} /> 记忆负载</p><h2>接下来会到期多少</h2></div></div>
              <ForecastChart />
            </section>
          </div>

          <div className="stats-grid">
            <section className="panel chart-panel">
              <div className="panel-head"><div><p className="eyebrow"><Target size={14} /> 保持率</p><h2>最近 14 天</h2></div></div>
              <RetentionChart />
            </section>
            <section className="panel chart-panel">
              <div className="panel-head"><div><p className="eyebrow"><Sparkles size={14} /> 元认知校准</p><h2>你以为会，和真的会</h2></div></div>
              <CalibrationChart />
            </section>
            <section className="panel chart-panel">
              <div className="panel-head"><div><p className="eyebrow"><Flame size={14} /> 回忆难度</p><h2>评分分布</h2></div></div>
              <RatingChart />
            </section>
          </div>

          {insights.length > 0 && (
            <section className="insight-strip">
              <div className="insight-head"><p className="eyebrow"><Sparkles size={14} /> 学习洞察</p><h2>从数据里读出的几件事</h2></div>
              <div className="insight-grid">
                {insights.map((insight) => (
                  <div className={`insight-card ${insight.tone}`} key={insight.title}>
                    <span className="insight-icon">{insight.tone === 'red' ? <AlertTriangle size={17} /> : insight.tone === 'amber' ? <AlertTriangle size={17} /> : <TrendingUp size={17} />}</span>
                    <h3>{insight.title}</h3>
                    <p>{insight.body}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="panel source-stats-panel">
            <div className="panel-head"><div><p className="eyebrow"><Brain size={14} /> 资料掌握度</p><h2>哪片水域还需要下功夫</h2></div><Link to="/library" className="link-more">全部资料</Link></div>
            {sourceStats.length === 0 ? <p className="panel-empty">还没有资料。</p> : (
              <div className="source-stats-list">
                {sourceStats.map((item) => (
                  <div className="source-stat-row" key={item.source.id}>
                    <div className="source-stat-name">
                      <Link to={`/library/${item.source.id}`}>{item.source.title}</Link>
                      <small>{item.cards} 张卡 · {item.concepts} 个概念</small>
                    </div>
                    <div className="source-stat-bar"><i style={{ width: `${item.mastery}%` }} /></div>
                    <strong>{Math.round(item.mastery)}%</strong>
                    <span className="source-stat-tag">{item.source.tags[0] ? `#${item.source.tags[0]}` : '—'}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <footer className="stats-foot">
        <span>统计口径：一次“提取”= 一次卡片作答；答对率按判定结果计算；记忆强度来自 FSRS-6 的稳定度与当前可提取概率。</span>
        <Link to="/science">阅读学习方法 <Sparkles size={13} /></Link>
      </footer>
    </div>
  );
}

