import { createMemory } from './fsrs';
import type { AppState, Card, Concept, QuestionType, Source } from './types';

const now = new Date().toISOString();

const learningContent = `# 学习科学：把努力用在记忆的刀刃上

> 这份示例资料不是「速成技巧合集」，而是几条能直接改变学习方式的认知科学原则。先读一遍，再去做题；做题时先回忆，再看答案。

## 检索练习

**检索练习**（retrieval practice）是指在不看资料的情况下，主动从记忆中提取信息，然后再核对答案。它和反复阅读最大的区别是：阅读让你产生「我熟悉它」的感觉，提取才真正改变记忆的可及性。每次成功提取，都会让这条记忆在之后更容易被再次提取；即使提取失败，只要随后获得正确答案，也会带来明显的学习收益。这就是**测验效应**（testing effect）。

一个常见误区是把「划重点」当成检索。划重点仍然是在看资料，真正的检索必须先把资料合上，让大脑自己把答案找出来。

## 间隔重复

**间隔重复**（spaced repetition）不是简单地「多复习几遍」，而是把复习分散到逐渐拉长的时间间隔里。关键在于：在记忆即将变得模糊、但还没有完全消失时，安排下一次提取。相比一次性集中复习，间隔复习在长期保持上通常更有效，这就是**间隔效应**（spacing effect）。

间隔多长才合适，取决于材料难度、你的记忆状态和你想保持多久。FSRS 这类算法会根据每次评分动态调整下一次复习时间，而不是给所有卡片套用同一个固定间隔。

## 交错练习

**交错练习**（interleaving）是把不同类型、不同主题的问题混在一起练，而不是把同一类题连续刷完（块状练习）。刚切换题型时，你会觉得更吃力、正确率也可能下降，因为你要先判断「这是哪一类问题」。但这种辨别过程本身是学习的一部分，长期看往往能提升迁移和区分能力。

交错不是乱序：它需要你有一定基础，并且能在反馈中纠正。如果连基本概念都还没建立，先做少量块状练习打底，再进入交错，通常更合理。

## 细化追问

**细化追问**（elaborative interrogation）是不断问「为什么」「它如何与我已经知道的东西关联」「如果条件变了会怎样」。孤立的事实很难记，放进因果链和已有知识网络里才更稳。

一个实用句式是：「为什么这个结论成立？如果去掉其中一个条件，它还成立吗？」这类问题没有唯一模板，重点是逼自己建立解释，而不是背下更多句子。

## 合意困难

**合意困难**（desirable difficulties）指那些会增加当下难度、却有利于长期学习和迁移的安排，例如先尝试回忆再看答案、间隔复习、交错练习、用自己的话解释。关键在「合意」：困难必须落在你现有能力边缘，并且有反馈和纠正。

如果难到完全无法推进，或者只是无意义的干扰，那就不是合意困难。难度本身不是目的，能在困难中获得了什么才是。

## 元认知校准

**元认知校准**（metacognitive calibration）是比较「我以为自己掌握了多少」和「我实际表现如何」的能力。反复阅读会带来流畅感，让人高估掌握程度；先作答、再对照答案，能暴露真实的缺口。

答题前估一个把握程度，答完后对照结果，是很便宜的校准训练。长期看，准确知道自己「哪里不会」，比盲目增加学习时间更能提高效率。

## 原子化卡片

一张好卡片只考一个知识点。如果一道题同时要求定义、条件和例子，答错时你很难知道是哪一环断了，复习也会变得低效。把知识拆成最小可独立回答的单位，再用追问和关联把它们连起来。这就是 SuperMemo 所说的**最小信息原则**。

原子化不等于碎片化。卡片负责把一个点练到可提取，资料和追问负责把这个点放回整体结构。

## 睡眠与巩固

睡眠不是学习的空白期。在睡眠中，新形成的记忆会被**巩固**、重组，并与已有知识建立联系。熬夜多刷两小时题，可能换来第二天的注意力下降和提取困难。

把复习安排在睡前一段时间，保证足够睡眠，通常比牺牲睡眠更划算。睡眠不能替代复习，但它会让复习的收益真正沉淀下来。

## 把原则变成动作

1. 先合上资料，用一句话回答「这一节讲了什么」。
2. 对每个关键概念，写一个「为什么/如何/举个例子」的问题。
3. 把问题分散到几天，而不是一次刷完。
4. 每次答完，对照答案，标出你漏掉的那一个关键词。
5. 不懂就追问，直到你能用自己的话讲给一个外行听。`;

const manualContent = `# 问渠使用手册

问渠是一个本地优先的个人学习引擎：资料、卡片、复习记录和对话都保存在你的浏览器里，不需要注册账号。

## 三个核心动作

**收进来**：在「资料」里新建笔记，或导入 Markdown、TXT、PDF、DOCX。Obsidian 的整个文件夹也可以导入，文件夹路径会变成标签。

**炼出来**：打开一篇资料，点「提炼问题」。本地规则会从标题、定义句和关键术语中生成回忆题、填空题和选择题；接入 AI 后，可以让它生成更偏理解和迁移的问题。生成结果会先给你预览，确认后才进入题库。

**练到会**：在「今日」开始复习。每道题都先作答，再揭示答案和解析；不管答对答错，你都会看到完整答案。然后按「忘记了 / 有点难 / 想起来了 / 太简单」评分，FSRS-6 会根据你的真实表现安排下一次复习。

## 记忆库不是分数

「记忆库」里的强度不是考试分数，而是根据 FSRS 的稳定度和当前可提取概率估算的。它会随着时间自然下降，也会因为一次成功的提取而上升。你不需要追求每天都是 100%，只需要在记忆快模糊时把它取出来。

## 不懂就追问

每道题的反馈区都有「追问导师」。没有接入 AI 时，导师会从你的资料里找相关段落，并用苏格拉底式问题帮你拆解；接入任意 OpenAI 兼容接口后，它会直接回答、举例，并继续追问来检验你的理解。

你的追问记录也会保存在本地，可以随时回来接着聊。

## 一些诚实的话

工具只能安排「什么时候练」和「练什么」，不能替你完成提取。真正让记忆变牢的，是你合上资料、努力回忆的那几十秒。`;

const sources: Source[] = [
  {
    id: 'src_seed_learning',
    title: '学习科学：把努力用在记忆的刀刃上',
    content: learningContent,
    kind: 'markdown',
    tags: ['学习方法', '认知科学', '示例'],
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'src_seed_manual',
    title: '问渠使用手册',
    content: manualContent,
    kind: 'note',
    tags: ['使用说明'],
    createdAt: now,
    updatedAt: now,
  },
];

interface ConceptSeed {
  id: string;
  name: string;
  summary: string;
  tags: string[];
}

const conceptSeeds: ConceptSeed[] = [
  {
    id: 'con_seed_retrieval',
    name: '检索练习',
    summary: '在不看资料的情况下主动提取信息，再核对答案。提取本身会改变记忆的可及性。',
    tags: ['记忆', '测验效应'],
  },
  {
    id: 'con_seed_spacing',
    name: '间隔重复',
    summary: '把复习分散到逐渐拉长的时间间隔，在记忆即将模糊时再次提取。',
    tags: ['记忆', 'FSRS'],
  },
  {
    id: 'con_seed_interleaving',
    name: '交错练习',
    summary: '混合不同类型和主题的问题，用辨别过程提升长期迁移能力。',
    tags: ['练习', '迁移'],
  },
  {
    id: 'con_seed_elaboration',
    name: '细化追问',
    summary: '用为什么、如何关联、条件变化等问题，把事实放进因果链和知识网络。',
    tags: ['理解', '提问'],
  },
  {
    id: 'con_seed_difficulty',
    name: '合意困难',
    summary: '增加当下难度但有利于长期保持的安排，必须落在能力边缘并有反馈。',
    tags: ['学习科学'],
  },
  {
    id: 'con_seed_calibration',
    name: '元认知校准',
    summary: '比较主观把握和实际表现，让「我以为会」逐渐接近「我真的会」。',
    tags: ['元认知'],
  },
  {
    id: 'con_seed_atomic',
    name: '原子化卡片',
    summary: '一张卡只考一个可独立回答的点，避免定义、条件和例子混在一起。',
    tags: ['卡片', '最小信息原则'],
  },
  {
    id: 'con_seed_sleep',
    name: '睡眠与巩固',
    summary: '睡眠会巩固和重组新记忆，牺牲睡眠换刷题时间往往得不偿失。',
    tags: ['睡眠', '巩固'],
  },
];

const concepts: Concept[] = conceptSeeds.map((seed) => ({
  id: seed.id,
  sourceId: 'src_seed_learning',
  name: seed.name,
  summary: seed.summary,
  tags: seed.tags,
  createdAt: now,
}));

interface CardSeed {
  id: string;
  conceptId: string;
  type: QuestionType;
  prompt: string;
  answer: string;
  explanation: string;
  options?: string[];
  correctIndex?: number;
  sourceQuote: string;
  tags: string[];
}

const cardSeeds: CardSeed[] = [
  {
    id: 'card_seed_retrieval_1',
    conceptId: 'con_seed_retrieval',
    type: 'recall',
    prompt: '不看资料，用自己的话说明：什么是检索练习？它为什么比反复阅读更有效？',
    answer:
      '检索练习是在不看资料的情况下主动从记忆中提取信息，再核对答案。反复阅读主要带来熟悉感，而主动提取会真正改变记忆的可及性；即使提取失败，随后获得反馈也能促进学习。',
    explanation:
      '参考答案的关键词是「主动提取」「不看资料」「核对反馈」「测验效应」。只说「多复习」还不够，检索练习的核心是让大脑先自己找答案。',
    sourceQuote:
      '检索练习是指在不看资料的情况下，主动从记忆中提取信息，然后再核对答案。它和反复阅读最大的区别是：阅读让你产生「我熟悉它」的感觉，提取才真正改变记忆的可及性。',
    tags: ['检索练习', '核心定义'],
  },
  {
    id: 'card_seed_retrieval_2',
    conceptId: 'con_seed_retrieval',
    type: 'cloze',
    prompt: '真正加固记忆的，不是把答案再看一遍，而是先____，再获得反馈。',
    answer: '主动提取',
    explanation:
      '看答案只增加了熟悉感；先让大脑努力提取，哪怕失败，随后的反馈才会被更好地编码。',
    sourceQuote: '每次成功提取，都会让这条记忆在之后更容易被再次提取；即使提取失败，只要随后获得正确答案，也会带来明显的学习收益。',
    tags: ['检索练习', '填空'],
  },
  {
    id: 'card_seed_retrieval_3',
    conceptId: 'con_seed_retrieval',
    type: 'choice',
    prompt: '下列哪种做法最符合检索练习？',
    options: ['合上资料，回忆这一节的核心观点', '用荧光笔把重点划出来', '把笔记从头到尾重读三遍', '把老师的讲解再听一遍'],
    correctIndex: 0,
    answer: '合上资料，回忆这一节的核心观点',
    explanation:
      '检索必须发生在「不看资料」的状态下。划重点、重读和重听都仍然在输入信息，不能替代主动提取。',
    sourceQuote: '一个常见误区是把「划重点」当成检索。划重点仍然是在看资料，真正的检索必须先把资料合上，让大脑自己把答案找出来。',
    tags: ['检索练习', '辨别'],
  },
  {
    id: 'card_seed_spacing_1',
    conceptId: 'con_seed_spacing',
    type: 'recall',
    prompt: '间隔重复安排在什么时机复习，效果最好？为什么？',
    answer:
      '最好在记忆即将变得模糊、但还没有完全消失时安排下一次提取。这时提取需要付出努力，却仍然能够成功，能更有效地增强长期保持。',
    explanation:
      '关键词是「即将模糊」「还没有完全消失」「付出努力」。间隔太短没有提取难度，间隔太长则提取失败过多。',
    sourceQuote: '关键在于：在记忆即将变得模糊、但还没有完全消失时，安排下一次提取。',
    tags: ['间隔重复', '核心定义'],
  },
  {
    id: 'card_seed_spacing_2',
    conceptId: 'con_seed_spacing',
    type: 'cloze',
    prompt: '间隔重复的关键，是在记忆即将变得____、但还没有完全消失时，安排下一次提取。',
    answer: '模糊',
    explanation:
      '「模糊但还在」是理想的学习区：提取有难度，却不至于完全失败。',
    sourceQuote: '关键在于：在记忆即将变得模糊、但还没有完全消失时，安排下一次提取。',
    tags: ['间隔重复', '填空'],
  },
  {
    id: 'card_seed_spacing_3',
    conceptId: 'con_seed_spacing',
    type: 'explain',
    prompt: '用自己的话解释：为什么「临时抱佛脚」能在考试前奏效，却不利于长期记忆？',
    answer:
      '临时抱佛脚把大量复习挤在很短的间隔里，能迅速提高考前熟悉度，但缺少逐渐拉长的间隔提取。间隔效应要求在记忆快模糊时再次提取，才能增强长期保持。',
    explanation:
      '要点是区分「短期表现」和「长期学习」。集中复习可以提升当下表现，但长期保持通常不如分散复习。',
    sourceQuote: '相比一次性集中复习，间隔复习在长期保持上通常更有效，这就是间隔效应。',
    tags: ['间隔重复', '迁移'],
  },
  {
    id: 'card_seed_interleaving_1',
    conceptId: 'con_seed_interleaving',
    type: 'recall',
    prompt: '什么是交错练习？它和「块状练习」有什么区别？',
    answer:
      '交错练习是把不同类型、不同主题的问题混在一起练；块状练习是把同一类题连续刷完。交错会迫使你不断辨别题型，当下更吃力，但长期可能提升迁移和区分能力。',
    explanation:
      '不要只答「混着学」。关键差异是：交错要求在题型之间做辨别和选择，而块状练习可以靠惯性重复。',
    sourceQuote: '交错练习是把不同类型、不同主题的问题混在一起练，而不是把同一类题连续刷完（块状练习）。',
    tags: ['交错练习', '核心定义'],
  },
  {
    id: 'card_seed_interleaving_2',
    conceptId: 'con_seed_interleaving',
    type: 'choice',
    prompt: '要复习 A、B、C 三个主题，哪种安排最接近交错练习？',
    options: ['AAA BBB CCC', 'ABC ABC ABC', 'AAAAAA BBB', '只复习自己最不熟悉的 A'],
    correctIndex: 1,
    answer: 'ABC ABC ABC',
    explanation:
      '交错不是把同类题堆在一起，而是在不同主题之间反复切换。ABC ABC ABC 迫使你每次重新判断题型。',
    sourceQuote: '交错练习是把不同类型、不同主题的问题混在一起练，而不是把同一类题连续刷完（块状练习）。',
    tags: ['交错练习', '辨别'],
  },
  {
    id: 'card_seed_interleaving_3',
    conceptId: 'con_seed_interleaving',
    type: 'explain',
    prompt: '交错练习常让当下正确率下降，为什么仍可能是更好的长期策略？',
    answer:
      '因为交错迫使你辨别「这是哪一类问题」，并练习在不同策略之间切换。这个辨别过程增加了当下难度，却训练了迁移和区分能力，所以长期表现可能更好。',
    explanation:
      '这是「合意困难」的一个例子：当下表现变差不等于学习没有发生。判断学习效果要看长期保持和迁移，而不只看练习时的流畅度。',
    sourceQuote: '刚切换题型时，你会觉得更吃力、正确率也可能下降，因为你要先判断「这是哪一类问题」。但这种辨别过程本身是学习的一部分。',
    tags: ['交错练习', '合意困难'],
  },
  {
    id: 'card_seed_elaboration_1',
    conceptId: 'con_seed_elaboration',
    type: 'recall',
    prompt: '什么是细化追问？它通常追问哪几类问题？',
    answer:
      '细化追问是通过不断问「为什么」「它如何与已知知识关联」「如果条件变了会怎样」，把孤立事实放进因果链和知识网络中，从而加深理解。',
    explanation:
      '关键词是「为什么」「如何关联」「条件变化」。它的目的不是背更多句子，而是建立解释。',
    sourceQuote: '细化追问是不断问「为什么」「它如何与我已经知道的东西关联」「如果条件变了会怎样」。',
    tags: ['细化追问', '核心定义'],
  },
  {
    id: 'card_seed_elaboration_2',
    conceptId: 'con_seed_elaboration',
    type: 'cloze',
    prompt: '细化追问的核心，是把孤立事实放进____和已有知识网络中，而不是背下更多句子。',
    answer: '因果链',
    explanation:
      '孤立事实缺少挂钩，容易忘；放进因果链后，你可以从原因、结果和条件多个方向把它取出来。',
    sourceQuote: '孤立的事实很难记，放进因果链和已有知识网络里才更稳。',
    tags: ['细化追问', '填空'],
  },
  {
    id: 'card_seed_difficulty_1',
    conceptId: 'con_seed_difficulty',
    type: 'choice',
    prompt: '以下哪项是「合意困难」的例子？',
    options: ['先尝试回忆，再看答案', '把笔记的字体调大一点', '边听熟悉的音乐边抄写', '只复习自己已经掌握的内容'],
    correctIndex: 0,
    answer: '先尝试回忆，再看答案',
    explanation:
      '合意困难会增加当下难度，但指向长期学习。先回忆再看答案正是典型的检索练习；字体、音乐和只复习简单内容并不构成这种困难。',
    sourceQuote: '合意困难指那些会增加当下难度、却有利于长期学习和迁移的安排，例如先尝试回忆再看答案、间隔复习、交错练习。',
    tags: ['合意困难', '辨别'],
  },
  {
    id: 'card_seed_difficulty_2',
    conceptId: 'con_seed_difficulty',
    type: 'recall',
    prompt: '为什么学习中适度的困难可能是有益的？「合意」二字限制了哪些情况？',
    answer:
      '适度困难会迫使大脑进行更深层的提取、辨别和解释，有利于长期保持和迁移。但困难必须落在现有能力边缘，并且有反馈和纠正；难到无法推进或无意义的干扰不算合意困难。',
    explanation:
      '不要把所有困难都浪漫化。关键条件是「可推进」「有反馈」「在能力边缘」。',
    sourceQuote: '关键在「合意」：困难必须落在你现有能力边缘，并且有反馈和纠正。如果难到完全无法推进，或者只是无意义的干扰，那就不是合意困难。',
    tags: ['合意困难', '边界条件'],
  },
  {
    id: 'card_seed_calibration_1',
    conceptId: 'con_seed_calibration',
    type: 'recall',
    prompt: '什么是元认知校准？为什么它对学习效率很重要？',
    answer:
      '元认知校准是比较「我以为自己掌握了多少」和「我实际表现如何」。它能暴露真实缺口，避免把熟悉感误当成掌握，从而把时间投入到真正不会的地方。',
    explanation:
      '关键词是「主观把握」和「实际表现」的差距。校准不是自信训练，而是让判断更准确。',
    sourceQuote: '元认知校准是比较「我以为自己掌握了多少」和「我实际表现如何」的能力。',
    tags: ['元认知', '核心定义'],
  },
  {
    id: 'card_seed_calibration_2',
    conceptId: 'con_seed_calibration',
    type: 'cloze',
    prompt: '元认知校准，是比较「你以为自己会多少」和「____」之间的差距。',
    answer: '实际表现',
    explanation:
      '如果只看输入时的流畅感，很容易高估自己；只有实际作答，才能得到校准所需的反馈。',
    sourceQuote: '元认知校准是比较「我以为自己掌握了多少」和「我实际表现如何」的能力。',
    tags: ['元认知', '填空'],
  },
  {
    id: 'card_seed_calibration_3',
    conceptId: 'con_seed_calibration',
    type: 'explain',
    prompt: '答题前先估一个把握程度，答完再对照结果，这个动作对学习有什么价值？',
    answer:
      '它把主观把握和客观结果放在一起比较，训练更准确的元认知判断。长期看，你能更早发现「以为自己会、其实不会」的地方，把复习时间投向真正的薄弱点。',
    explanation:
      '这是一个低成本的校准实验。重点不是猜得准不准，而是持续记录差距并调整判断。',
    sourceQuote: '答题前估一个把握程度，答完后对照结果，是很便宜的校准训练。',
    tags: ['元认知', '应用'],
  },
  {
    id: 'card_seed_atomic_1',
    conceptId: 'con_seed_atomic',
    type: 'recall',
    prompt: '为什么一张学习卡片最好只考一个知识点？',
    answer:
      '一张卡只考一个点，答错时才能定位是哪一环断了，复习也更高效。如果同时考定义、条件和例子，错误原因会混在一起，难以针对性改进。',
    explanation:
      '这是「最小信息原则」。原子化不是把知识切碎丢弃，而是让每个点都能被独立提取，再用关联把整体连起来。',
    sourceQuote: '一张好卡片只考一个知识点。如果一道题同时要求定义、条件和例子，答错时你很难知道是哪一环断了。',
    tags: ['原子化', '卡片设计'],
  },
  {
    id: 'card_seed_atomic_2',
    conceptId: 'con_seed_atomic',
    type: 'choice',
    prompt: '下面哪张卡片最符合「原子化」原则？',
    options: [
      'FSRS 的稳定性指的是什么？',
      '请说明 FSRS、SM-2、Leitner 三种算法的区别、优缺点和适用场景',
      '学习科学有哪些内容？请全部列出',
      '如何在一个月内学会所有东西？',
    ],
    correctIndex: 0,
    answer: 'FSRS 的稳定性指的是什么？',
    explanation:
      '第一张卡只考一个可独立回答的概念。其他选项同时要求比较、列举或给出完整方案，错误时很难定位原因。',
    sourceQuote: '把知识拆成最小可独立回答的单位，再用追问和关联把它们连起来。',
    tags: ['原子化', '辨别'],
  },
  {
    id: 'card_seed_sleep_1',
    conceptId: 'con_seed_sleep',
    type: 'recall',
    prompt: '睡眠为什么对记忆巩固重要？',
    answer:
      '睡眠中，新形成的记忆会被巩固、重组，并与已有知识建立联系。睡眠不是学习的空白期，而是记忆沉淀的重要阶段。',
    explanation:
      '关键词是「巩固」「重组」「建立联系」。睡眠不能替代复习，但会影响复习收益能否沉淀。',
    sourceQuote: '睡眠不是学习的空白期。在睡眠中，新形成的记忆会被巩固、重组，并与已有知识建立联系。',
    tags: ['睡眠', '核心定义'],
  },
  {
    id: 'card_seed_sleep_2',
    conceptId: 'con_seed_sleep',
    type: 'explain',
    prompt: '如果明天有考试，今晚熬夜多刷两小时题，可能有什么代价？请用记忆巩固的角度解释。',
    answer:
      '熬夜会压缩睡眠中的记忆巩固和重组，第二天还可能注意力下降、提取困难。多刷的两小时未必能抵消这些代价，长期看也不如保证睡眠后分散复习。',
    explanation:
      '这不是说绝对不能临时复习，而是要考虑机会成本：牺牲睡眠会削弱记忆巩固和第二天的提取状态。',
    sourceQuote: '熬夜多刷两小时题，可能换来第二天的注意力下降和提取困难。把复习安排在睡前一段时间，保证足够睡眠，通常比牺牲睡眠更划算。',
    tags: ['睡眠', '应用'],
  },
];

function buildCards(): Card[] {
  const createdAt = new Date();
  const iso = createdAt.toISOString();
  return cardSeeds.map<Card>((seed) => ({
    id: seed.id,
    sourceId: 'src_seed_learning',
    conceptId: seed.conceptId,
    type: seed.type,
    prompt: seed.prompt,
    answer: seed.answer,
    explanation: seed.explanation,
    options: seed.options,
    correctIndex: seed.correctIndex,
    sourceQuote: seed.sourceQuote,
    tags: seed.tags,
    origin: 'seed',
    createdAt: iso,
    updatedAt: iso,
    memory: createMemory(seed.id, createdAt),
    stats: {
      attempts: 0,
      correct: 0,
      again: 0,
      lastResult: null,
      lastRating: null,
      lastReviewedAt: null,
      totalSeconds: 0,
    },
  }));
}

export function createSeedState(): AppState {
  return {
    schemaVersion: 1,
    sources,
    concepts,
    cards: buildCards(),
    reviews: [],
    chats: [],
    settings: {
      displayName: '',
      theme: 'paper',
      dailyNewLimit: 20,
      dailyReviewLimit: 100,
      examDate: null,
      examTitle: '',
      ai: {
        enabled: false,
        baseUrl: 'https://api.deepseek.com',
        apiKey: '',
        model: 'deepseek-flash',
        gradeWithAI: true,
      },
      onboarded: false,
    },
    createdAt: now,
    updatedAt: now,
  };
}
