export interface QuizQuestion {
  /** 组内序号（1 起） */
  n: number;
  /** 题号，如 A1 */
  qid: string;
  text: string;
  /** 参考答案（轻量 Markdown；可能为空 = 还没写） */
  answer: string;
}

export interface QuizSection {
  letter: string;
  label: string;
  desc: string;
  items: QuizQuestion[];
}

/** 剥掉可选的 <details> 包装，只留内容 */
function unwrap(block: string): string {
  let s = block.trim();
  s = s.replace(/^<details>\s*/i, '').replace(/<\/details>\s*$/i, '');
  s = s.replace(/<summary>[\s\S]*?<\/summary>/i, '');
  return s.trim();
}

/**
 * 解析 questions.md：题组 + 题目 + 缩进的参考答案。
 *
 * 约定：
 *   `## A 组 · 边界（说明）`  → 开一组
 *   `1. 问题文本`              → 一道题
 *   随后缩进 3 空格以上的块     → 这道题的参考答案（可含列表，可包 <details>）
 */
export function parseQuestions(md: string): QuizSection[] {
  const lines = md.split('\n');
  const sections: QuizSection[] = [];

  let cur: QuizSection | null = null;
  let q: QuizQuestion | null = null;
  let buf: string[] = [];

  const flush = () => {
    if (q) {
      q.answer = unwrap(buf.join('\n'));
      q = null;
    }
    buf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();

    const head = line.match(/^##\s+([A-Z])\s*组\s*·\s*([^（(\s]+)\s*(?:[（(](.*?)[）)])?/);
    if (head) {
      flush();
      cur = { letter: head[1], label: head[2].trim(), desc: (head[3] ?? '').trim(), items: [] };
      sections.push(cur);
      continue;
    }
    if (line.startsWith('## ')) {
      flush();
      cur = null;
      continue;
    }
    if (!cur) continue;

    const m = line.match(/^(\d+)\.\s+(.+)$/);
    if (m) {
      flush();
      const n = cur.items.length + 1;
      q = { n, qid: `${cur.letter}${n}`, text: m[2].trim(), answer: '' };
      cur.items.push(q);
      continue;
    }

    // 参考答案：缩进 ≥3 空格（空行后紧跟缩进行也算）
    if (q) {
      if (/^\s{3,}\S/.test(raw)) {
        buf.push(raw.replace(/^\s{3}/, ''));
      } else if (line === '' && /^\s{3,}\S/.test(lines[i + 1] ?? '')) {
        buf.push('');
      }
    }
  }
  flush();

  return sections.filter((s) => s.items.length > 0);
}

/** 题面/答案来自 Markdown，去掉行内代码记号，纯文本更好读 */
export const plain = (t: string): string => t.replace(/`/g, '');
