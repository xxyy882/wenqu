import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  FlaskConical,
  Layers,
  Moon,
  Network,
  Search,
  Sparkles,
  Target,
} from 'lucide-react';
import { Button } from '../components/Button';

const principles = [
  {
    icon: Search,
    title: '检索练习',
    en: 'Retrieval practice',
    body: '从记忆中主动取出信息，比再次阅读更能改变记忆的可及性。哪怕提取失败，随后获得反馈也能促进学习。',
    app: '每道题都先作答，再揭示答案；不做“看一遍就会”的假动作。',
  },
  {
    icon: Layers,
    title: '间隔重复',
    en: 'Spaced repetition',
    body: '把复习分散到逐渐拉长的间隔，在记忆快要模糊时再次提取。长期保持通常优于一次性集中复习。',
    app: 'FSRS-6 根据每次评分更新稳定度和难度，动态安排下一次复习。',
  },
  {
    icon: Network,
    title: '交错与连接',
    en: 'Interleaving & connection',
    body: '混合不同题型和主题，迫使大脑辨别“这是哪类问题”。连接概念，能增加提取路径。',
    app: '队列按概念交错；知识图谱把概念、资料和双向链接放在一起。',
  },
  {
    icon: Target,
    title: '反馈与校准',
    en: 'Feedback & calibration',
    body: '即时反馈能纠正错误；比较“我以为会”和“实际表现”，能减少流畅感带来的过度自信。',
    app: '每题展示参考答案与解析；答题前可估把握，统计页显示校准曲线。',
  },
];

export function SciencePage() {
  const navigate = useNavigate();
  return (
    <div className="page science-page">
      <header className="page-head">
        <div>
          <p className="eyebrow"><FlaskConical size={14} /> 学习科学</p>
          <h1>不是更努力，而是更符合记忆的规律。</h1>
          <p className="page-sub">问渠不是魔法，也不会替你理解。它只做一件事：把“提取—反馈—间隔”这条回路设计得更容易坚持。</p>
        </div>
        <div className="head-actions">
          <Button variant="primary" onClick={() => navigate('/study')} icon={<ArrowRight size={16} />}>去练一组</Button>
        </div>
      </header>

      <section className="science-hero">
        <div>
          <p className="eyebrow"><Sparkles size={14} /> 一句话版本</p>
          <blockquote>“记忆不是被放进去的，而是被取出来的。”</blockquote>
          <p>每一次成功的提取，都会让下一次提取更容易；每一次带着反馈的失败，也会让记忆变得更精确。这就是问渠把“答题”放在“看资料”前面的原因。</p>
        </div>
        <div className="science-hero-mark" aria-hidden="true">
          <span>取</span>
          <i />
          <span>忆</span>
          <i />
          <span>间</span>
          <i />
          <span>隔</span>
        </div>
      </section>

      <section className="science-principles">
        {principles.map((item, index) => (
          <article className="principle-card" key={item.title}>
            <div className="principle-no">0{index + 1}</div>
            <span className="principle-icon"><item.icon size={20} /></span>
            <h2>{item.title}</h2>
            <small>{item.en}</small>
            <p>{item.body}</p>
            <div className="principle-app"><span>问渠怎么做</span>{item.app}</div>
          </article>
        ))}
      </section>

      <section className="science-loop">
        <div className="science-loop-head">
          <p className="eyebrow"><Brain size={14} /> 一次完整的学习回路</p>
          <h2>从资料到长期记忆</h2>
        </div>
        <div className="loop-steps">
          <div><span>01</span><strong>收进来</strong><p>保留原文，允许 Markdown、PDF、DOCX、Obsidian 文件夹进入。</p></div>
          <div><span>02</span><strong>拆成点</strong><p>一张卡只考一个点，避免错误归因；用概念把点连回整体。</p></div>
          <div><span>03</span><strong>先提取</strong><p>合上资料作答。回忆越费力，之后的反馈越有价值。</p></div>
          <div><span>04</span><strong>看反馈</strong><p>答案、解析、原文依据一次给全；不懂就继续追问。</p></div>
          <div><span>05</span><strong>再安排</strong><p>FSRS 根据真实表现更新记忆状态，把下一次放在合适的位置。</p></div>
        </div>
      </section>

      <div className="science-grid">
        <section className="panel science-note">
          <p className="eyebrow"><CheckCircle2 size={14} /> 诚实的边界</p>
          <h2>这些事，工具替不了你</h2>
          <ul>
            <li><strong>理解</strong>：卡片能训练提取，但不能代替你建立解释。遇到不懂，先追问“为什么”和“如果条件变了呢”。</li>
            <li><strong>睡眠</strong>：记忆巩固发生在睡眠里。熬夜刷题换来的，往往不是更多的记忆。</li>
            <li><strong>判断</strong>：自动提炼和 AI 都会出错。参考答案不是圣旨，原文和你的思考才是。</li>
            <li><strong>投入</strong>：再科学的间隔，也不能替代那几十秒真正费力的回忆。</li>
          </ul>
        </section>

        <section className="panel science-note">
          <p className="eyebrow"><BookOpen size={14} /> 设计借鉴</p>
          <h2>站在这些工具的肩上</h2>
          <ul className="borrow-list">
            <li><a href="https://obsidian.md" target="_blank" rel="noreferrer">Obsidian</a><span>本地优先、Markdown、双向链接与图谱</span></li>
            <li><a href="https://apps.ankiweb.net" target="_blank" rel="noreferrer">Anki</a><span>主动回忆、FSRS 调度、长期复习的工程实践</span></li>
            <li><a href="https://www.remnote.com" target="_blank" rel="noreferrer">RemNote</a><span>笔记与卡片同源、PDF 学习、AI 解释与导师</span></li>
            <li><a href="https://traverse.link" target="_blank" rel="noreferrer">Traverse</a><span>把知识地图、连接和间隔重复放在同一个学习循环里</span></li>
            <li><a href="https://www.supermemo.com" target="_blank" rel="noreferrer">SuperMemo</a><span>最小信息原则、增量阅读与优先级队列</span></li>
          </ul>
        </section>
      </div>

      <section className="references">
        <div className="references-head">
          <p className="eyebrow"><FlaskConical size={14} /> 参考文献与延伸阅读</p>
          <p>这里列的是学习科学中较有代表性的研究，不是“唯一真理”。读原文，比读结论更重要。</p>
        </div>
        <ol>
          <li>
            Roediger, H. L., &amp; Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention. <em>Psychological Science</em>, 17(3), 249–255.{' '}
            <a href="https://doi.org/10.1111/j.1467-9280.2006.01693.x" target="_blank" rel="noreferrer">doi</a>
          </li>
          <li>
            Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., &amp; Rohrer, D. (2006). Distributed practice in verbal recall tasks: A review and quantitative synthesis. <em>Psychological Bulletin</em>, 132(3), 354–380.{' '}
            <a href="https://doi.org/10.1037/0033-2909.132.3.354" target="_blank" rel="noreferrer">doi</a>
          </li>
          <li>
            Rohrer, D., &amp; Taylor, K. (2007). The shuffling of mathematics problems improves learning. <em>Instructional Science</em>, 35, 481–498.{' '}
            <a href="https://doi.org/10.1007/s11251-007-9015-8" target="_blank" rel="noreferrer">doi</a>
          </li>
          <li>
            Bjork, E. L., &amp; Bjork, R. A. (2011). Making things hard on yourself, but in a good way: Creating desirable difficulties to enhance learning.{' '}
            <a href="https://bjorklab.psych.ucla.edu/wp-content/uploads/sites/13/2016/04/EBjork_RBjork_2011.pdf" target="_blank" rel="noreferrer">PDF</a>
          </li>
          <li>
            Open Spaced Repetition. <em>FSRS: Free Spaced Repetition Scheduler</em>.{' '}
            <a href="https://github.com/open-spaced-repetition/fsrs4anki" target="_blank" rel="noreferrer">GitHub</a>
            {' · '}
            <a href="https://docs.ankiweb.net/deck-options.html" target="_blank" rel="noreferrer">Anki 文档</a>
          </li>
          <li>
            SuperMemo. <em>Twenty rules of formulating knowledge</em>.{' '}
            <a href="https://www.supermemo.com/en/blog/twenty-rules-of-formulating-knowledge" target="_blank" rel="noreferrer">阅读</a>
          </li>
        </ol>
      </section>

      <footer className="science-foot">
        <span><Moon size={14} /> 今晚少刷十分钟，去睡觉，也是一种学习。</span>
        <Link to="/today">回到今日 <ArrowRight size={14} /></Link>
      </footer>
    </div>
  );
}
