export interface QuizSection {
  letter: string;
  label: string;
  desc: string;
  items: string[];
}

export interface QuizItem {
  letter: string;
  label: string;
  qid: string;
  text: string;
}

/**
 * 从 questions.md 的原始 Markdown 里解析出结构化追问。
 * 约定：`## A 组 · 边界（说明）` 开一组，其下 `1. xxx` 为一道题。
 * 保持 Markdown 为唯一真实源，前端不重复维护数据。
 */
export function parseQuestions(md: string): QuizSection[] {
  const sections: QuizSection[] = [];
  let cur: QuizSection | null = null;

  for (const raw of md.split('\n')) {
    const line = raw.trim();

    const head = line.match(/^##\s+([A-Z])\s*组\s*·\s*([^（(\s]+)\s*(?:[（(](.*?)[）)])?/);
    if (head) {
      cur = { letter: head[1], label: head[2].trim(), desc: (head[3] ?? '').trim(), items: [] };
      sections.push(cur);
      continue;
    }
    if (line.startsWith('## ')) { cur = null; continue; }
    if (!cur) continue;

    const item = line.match(/^(\d+)\.\s+(.+)$/);
    if (item) cur.items.push(item[2].trim());
  }

  return sections.filter((s) => s.items.length > 0);
}

/** 题目正文来自 Markdown，去掉行内代码记号让纯文本更好读 */
const plain = (t: string): string => t.replace(/`/g, '');

export function flattenQuestions(sections: QuizSection[]): QuizItem[] {
  return sections.flatMap((s) =>
    s.items.map((text, i) => ({
      letter: s.letter,
      label: s.label,
      qid: `${s.letter}${i + 1}`,
      text: plain(text),
    })),
  );
}
