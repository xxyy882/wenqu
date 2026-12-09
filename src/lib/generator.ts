import type { GeneratedCard, Source } from './types';
import { escapeRegExp, shuffle, stripMarkdown, truncate } from './utils';

interface Section {
  heading: string;
  path: string;
  body: string;
}

const GENERIC_HEADINGS = new Set([
  '总结', '小结', '练习', '习题', '答案', '参考资料', '参考', '延伸阅读', '目录', '导言',
  '前言', '序言', '写在前面', '背景', '说明', '备注', '附录', '后记', '致谢', '正文',
  '把原则变成动作', '行动清单', '如何应用', '接下来做什么', '今日行动', '练习建议',
]);

const GENERIC_TERMS = new Set([
  '学习', '知识', '内容', '方法', '问题', '资料', '时候', '东西', '事情', '部分', '方面',
  '过程', '结果', '原因', '例子', '情况', '方式', '能力', '理解', '记忆', '复习', '答案',
]);

function cleanHeading(value: string): string {
  return value
    .replace(/^[#\s]+/, '')
    .replace(/^\d+[.、)]\s*/, '')
    .replace(/^[一二三四五六七八九十]+[、.]\s*/, '')
    .replace(/[*_`~]/g, '')
    .replace(/[：:]\s*$/, '')
    .trim()
    .slice(0, 40);
}

export function parseMarkdownSections(content: string): Section[] {
  const withoutFrontmatter = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const lines = withoutFrontmatter.split(/\r?\n/);
  const sections: Section[] = [];
  const stack: Array<{ level: number; title: string }> = [];
  let currentHeading = '';
  let currentPath = '';
  let buffer: string[] = [];
  let inCode = false;

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (body) sections.push({ heading: currentHeading, path: currentPath, body });
    buffer = [];
  };

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inCode = !inCode;
      buffer.push(line);
      continue;
    }
    if (inCode) {
      buffer.push(line);
      continue;
    }
    const match = line.match(/^(#{1,4})\s+(.+)$/);
    if (match) {
      flush();
      const level = match[1].length;
      const title = cleanHeading(match[2]);
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, title });
      currentHeading = title;
      currentPath = stack.map((item) => item.title).join(' / ');
      continue;
    }
    buffer.push(line);
  }
  flush();

  const specific = sections.filter((section) => section.heading && !GENERIC_HEADINGS.has(section.heading) && stripMarkdown(section.body).length >= 50);
  if (specific.length >= 2) {
    return mergeSections(specific);
  }

  const meaningful = sections.filter((section) => stripMarkdown(section.body).length >= 40);
  if (meaningful.length) {
    const withHeading = meaningful.filter((section) => section.heading && !GENERIC_HEADINGS.has(section.heading));
    if (withHeading.length >= 1) return mergeSections(withHeading);
    return mergeSections(meaningful);
  }

  const plain = stripMarkdown(withoutFrontmatter);
  if (!plain) return [];
  const chunks = plain.split(/\n\s*\n/).map((chunk) => chunk.trim()).filter((chunk) => chunk.length >= 40);
  return chunks.slice(0, 12).map((chunk, index) => ({
    heading: '',
    path: index === 0 ? '' : `第 ${index + 1} 段`,
    body: chunk,
  }));
}

function mergeSections(sections: Section[]): Section[] {
  const map = new Map<string, Section>();
  for (const section of sections) {
    const key = `${section.path}::${section.heading}`;
    const existing = map.get(key);
    if (existing) {
      existing.body = `${existing.body}\n\n${section.body}`;
    } else {
      map.set(key, { ...section });
    }
  }
  return [...map.values()];
}

function splitSentences(text: string): string[] {
  const normalized = text.replace(/\r/g, '').replace(/^\s*[-*>]\s+/gm, '');
  return normalized
    .split(/(?<=[。！？!?；;])|\n+/)
    .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
    .filter((sentence) => sentence.length >= 8)
    .map((sentence) => (sentence.length > 320 ? `${sentence.slice(0, 320)}…` : sentence));
}

function buildSummary(sentences: string[]): string {
  const selected: string[] = [];
  let length = 0;
  for (const sentence of sentences) {
    if (selected.length >= 3 || length >= 230) break;
    if (selected.includes(sentence)) continue;
    selected.push(sentence);
    length += sentence.length;
  }
  return selected.join('') || sentences[0] || '';
}

function detectDefinition(sentences: string[], concept: string): string {
  const definitionPattern = /(是指|指的是|是|指|意味着|被称为|称为|定义为)/;
  const preferred = sentences.find((sentence) => sentence.includes(concept) && definitionPattern.test(sentence));
  return preferred ?? sentences.find((sentence) => definitionPattern.test(sentence)) ?? sentences[0] ?? '';
}

function detectBoldTerms(body: string): string[] {
  const terms: string[] = [];
  for (const match of body.matchAll(/\*\*([^*\n]{2,24})\*\*|__([^_\n]{2,24})__|`([^`\n]{2,24})`/g)) {
    const value = cleanHeading(match[1] || match[2] || match[3] || '');
    if (value && !GENERIC_TERMS.has(value)) terms.push(value);
  }
  return [...new Set(terms)];
}

function detectDefinitionTerm(sentences: string[]): string {
  for (const sentence of sentences) {
    const match = sentence.match(/^([\p{Script=Han}A-Za-z0-9][^，。；：\n]{1,22}?)(?:是指|指的是|是|指|意味着|被称为|称为|定义为)/u);
    if (!match) continue;
    const term = cleanHeading(match[1]);
    if (term.length < 2 || term.length > 24) continue;
    if (/^(它|他|她|这|那|其|此|我们|你们|作者|本文|本书|上面|下面)/.test(term)) continue;
    if (GENERIC_TERMS.has(term)) continue;
    return term;
  }
  return '';
}

function containsTerm(sentence: string, term: string): boolean {
  if (!term) return false;
  return new RegExp(escapeRegExp(term), 'i').test(sentence);
}

function makeCloze(sentence: string, term: string): string | null {
  if (!term || !containsTerm(sentence, term)) return null;
  const pattern = new RegExp(`${escapeRegExp(term)}(?:\\s*[（(][^）)]{1,42}[）)])?`, 'i');
  const next = sentence.replace(pattern, `{{c1::${term}}}`);
  if (next === sentence) return null;
  if (next.length > 360) return null;
  return next;
}

function chooseConcept(section: Section, sentences: string[], sourceTitle: string): string {
  if (section.heading && !GENERIC_HEADINGS.has(section.heading)) return section.heading;
  const bold = detectBoldTerms(section.body);
  if (bold.length) return bold[0];
  const definitionTerm = detectDefinitionTerm(sentences);
  if (definitionTerm) return definitionTerm;
  if (sourceTitle) return sourceTitle;
  return '这段内容';
}

function conceptSummary(concept: string, sentences: string[]): string {
  const definition = detectDefinition(sentences, concept);
  const definitionIndex = sentences.indexOf(definition);
  const ordered = definitionIndex > 0 ? [definition, ...sentences.slice(0, definitionIndex), ...sentences.slice(definitionIndex + 1)] : sentences;
  return buildSummary(ordered);
}

function quoteFor(sentences: string[], term: string, max = 300): string {
  const selected = sentences.filter((sentence) => containsTerm(sentence, term)).slice(0, 2);
  const quote = (selected.length ? selected : sentences.slice(0, 2)).join('');
  return truncate(quote, max);
}

function cleanDefinitionForQuestion(summary: string, concept: string): string {
  let value = stripMarkdown(summary);
  if (concept && concept.length >= 2) {
    value = value.replace(new RegExp(`${escapeRegExp(concept)}(?:\\s*[（(][^）)]{1,42}[）)])?`, 'gi'), '它');
  }
  value = value.replace(/[（(]\s*[A-Za-z][^）)]{0,56}[）)]/g, ' ');
  value = value.replace(/^它(?:是指|指的是|是|指|意味着)/, '它').replace(/\s{2,}/g, ' ').trim();
  return truncate(value, 110);
}

export function generateLocalCards(source: Pick<Source, 'title' | 'content' | 'tags'>, maxCards = 12): GeneratedCard[] {
  const sections = parseMarkdownSections(source.content).filter((section) => stripMarkdown(section.body).length >= 50);
  if (!sections.length) return [];
  const drafts: Array<GeneratedCard & { concept: string }> = [];
  const conceptSummaries = new Map<string, string>();
  const conceptOrder: string[] = [];

  for (const section of sections.slice(0, 12)) {
    const plain = stripMarkdown(section.body);
    const sentences = splitSentences(plain);
    if (!sentences.length) continue;
    const concept = chooseConcept(section, sentences, source.title);
    if (!concept || concept.length < 2) continue;
    if (sections.length > 1 && concept.trim().toLowerCase() === source.title.trim().toLowerCase()) continue;
    if (conceptSummaries.has(concept)) continue;
    const summary = conceptSummary(concept, sentences);
    if (!summary || summary.length < 20) continue;
    conceptSummaries.set(concept, summary);
    conceptOrder.push(concept);

    const bold = detectBoldTerms(section.body);
    const definitionTerm = detectDefinitionTerm(sentences);
    const term =
      (bold.find((value) => sentences.some((sentence) => containsTerm(sentence, value))) ||
        (containsTerm(summary, concept) ? concept : '') ||
        definitionTerm ||
        bold[0] ||
        '') as string;

    const explanation = `来自《${source.title}》${section.path ? ` · ${section.path}` : ''}。先不看答案自己提取，再对照要点；记住关键关系，而不是逐字背诵。`;
    const tags = [...new Set([...source.tags.slice(0, 3), concept])].slice(0, 5);

    drafts.push({
      type: 'recall',
      concept,
      prompt: `不看资料，用自己的话说明「${concept}」的核心含义。`,
      answer: summary,
      explanation,
      sourceQuote: quoteFor(sentences, term || concept),
      tags,
      origin: 'local',
    });

    const clozeSentence =
      sentences.find((sentence) => term && containsTerm(sentence, term)) ||
      sentences.find((sentence) => containsTerm(sentence, concept));
    if (clozeSentence && term && term.length >= 2 && !GENERIC_TERMS.has(term)) {
      const cloze = makeCloze(clozeSentence, term);
      if (cloze) {
        drafts.push({
          type: 'cloze',
          concept,
          prompt: cloze,
          answer: term,
          explanation: `这个空考的是「${term}」在句子中的作用。填完后把整句话读一遍，确认因果关系说得通。`,
          sourceQuote: clozeSentence,
          tags,
          origin: 'local',
        });
      }
    }
  }

  if (conceptOrder.length >= 4) {
    const choices = conceptOrder.slice(0, 2);
    for (const concept of choices) {
      const summary = conceptSummaries.get(concept) ?? '';
      const definition = cleanDefinitionForQuestion(summary, concept);
      if (definition.length < 16) continue;
      const distractors = shuffle(conceptOrder.filter((name) => name !== concept)).slice(0, 3);
      if (distractors.length < 3) continue;
      const options = shuffle([concept, ...distractors]);
      const correctIndex = options.indexOf(concept);
      drafts.push({
        type: 'choice',
        concept,
        prompt: `资料中这样描述：「${definition}」。它指的是哪个概念？`,
        answer: concept,
        explanation: `正确概念是「${concept}」。选择题的价值在于辨别相近概念；答完后请回到原文，找出其他概念与它的差别。`,
        options,
        correctIndex,
        sourceQuote: quoteFor(splitSentences(stripMarkdown(source.content)), concept, 260),
        tags: [...new Set([...source.tags.slice(0, 3), concept, '辨别'])].slice(0, 5),
        origin: 'local',
      });
    }
  }

  const causalSection = sections.find((section) => /因为|所以|导致|从而|因此|为了|机制|为什么|如何/.test(section.body));
  if (causalSection) {
    const sentences = splitSentences(stripMarkdown(causalSection.body));
    const concept = chooseConcept(causalSection, sentences, source.title);
    const summary = conceptSummaries.get(concept);
    if (concept && summary) {
      drafts.push({
        type: 'explain',
        concept,
        prompt: `用自己的话解释：${concept}为什么重要？它是如何起作用的？再举一个你学习或生活中的例子。`,
        answer: summary,
        explanation: `参考答案只给出核心解释。你自己的例子不需要和资料一样，但应该能体现「${concept}」的机制，而不是只重复名词。`,
        sourceQuote: quoteFor(sentences, concept, 280),
        tags: [...new Set([...source.tags.slice(0, 3), concept, '理解'])].slice(0, 5),
        origin: 'local',
      });
    }
  }

  const seen = new Set<string>();
  const unique = drafts.filter((card) => {
    const key = `${card.type}:${card.prompt}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const typeOrder: Record<GeneratedCard['type'], number> = { recall: 0, cloze: 1, choice: 2, explain: 3 };
  const groups = new Map<string, GeneratedCard[]>();
  for (const card of unique) {
    const list = groups.get(card.concept) ?? [];
    list.push(card);
    groups.set(card.concept, list);
  }

  const selected: GeneratedCard[] = [];
  const take = (card: GeneratedCard | undefined) => {
    if (!card || selected.length >= maxCards) return;
    if (selected.some((item) => item.type === card.type && item.prompt === card.prompt)) return;
    selected.push(card);
  };

  // One free-recall question for each concept keeps the set broad.
  for (const concept of conceptOrder) {
    take(groups.get(concept)?.find((card) => card.type === 'recall'));
  }
  // Reserve room for one explanation and one discrimination question.
  take(unique.find((card) => card.type === 'explain'));
  take(unique.find((card) => card.type === 'choice'));
  // Then add cloze questions across concepts, and fill any remaining slots.
  for (const concept of conceptOrder) {
    take(groups.get(concept)?.find((card) => card.type === 'cloze'));
  }
  for (const card of unique) take(card);

  const conceptRank = new Map(conceptOrder.map((concept, index) => [concept, index]));
  selected.sort((a, b) => {
    const conceptDiff = (conceptRank.get(a.concept) ?? 99) - (conceptRank.get(b.concept) ?? 99);
    return conceptDiff || typeOrder[a.type] - typeOrder[b.type];
  });
  return selected;
}

export function countSourceWords(content: string): number {
  return stripMarkdown(content).replace(/\s+/g, '').length;
}
