import type { Heading } from './types';
import { u } from './paths';

export interface AnswerRef {
  href: string;
  label: string;
}

/**
 * 题目分组 → 答案所在章节 的映射。
 * 设计原则：**按「组」映射而不是按「题」映射**——372 道题不可能逐条维护，
 * 而同一组题的答案天然落在同一节（A 组问边界→S3/S1，B 组问失效→S5……）。
 * 匹配不到就返回 null，界面上退化为「回读原文」，不阻塞。
 */
const TYPE_RULES: Record<string, Record<string, RegExp[]>> = {
  design: {
    A: [/^S3/, /^S1/, /找塌陷|定性/, /什么时候|必须/, /为什么/],
    B: [/^S5/, /^S4/, /失效剧本/, /正确(结构|模型|写法)/],
    C: [/^S4/, /^S5/, /加固|失效/, /迁移路径|正确/],
    D: [/迁移/],
  },
  diagnose: {
    A: [/^T1/, /^T2/, /分流|定位/],
    B: [/^T2/, /^T3/, /定位|根因/],
    C: [/^T3/, /^T2/, /根因|定位/],
    D: [/^T3/, /根因|预防/],
  },
  pitfall: {
    A: [/为什么错/, /机制/],
    B: [/什么时候/, /边界/],
    C: [/正确写法/, /各层|写什么/, /排查/, /隐患/, /正确修正/],
    D: [/延伸考点/, /迁移/],
  },
  scenario: {
    A: [/拆解/, /先决定|要不要停|0–1 分钟/, /算清楚|钱花在哪/, /链条|还原/, /子问题/, /背景/],
    B: [/防线/, /定位|六环/, /切入顺序|具体动作/, /组合|方案/, /就绪|准备/, /容量|开关/],
    C: [/决策/, /取舍/, /陷阱/, /冲突|优先级|停止点/, /修复/, /代价/],
    D: [/对外|说法/, /怎么证明|证明/, /时间线/, /复盘报告/, /交付|清单|回滚/, /机制问题/, /风险/],
    E: [/评审|被问|考点|评分点/],
  },
  model: {
    A: [/为什么错/, /四层|类型|约束|概念/],
    B: [/正确建模|正确模型|正确写法|运算|分摊/, /什么时候/],
    C: [/正确建模|正确模型|退款|对账|鉴权|性能/, /边界|隐患/],
    D: [/迁移提示/, /评分点/, /迁移/],
  },
};

const GENERIC: Record<string, RegExp[]> = {
  A: [/^S1/, /^T1/, /为什么错/, /约束|定性|概念/],
  B: [/^S5/, /^T3/, /什么时候/, /失效|边界/],
  C: [/^S4/, /^T2/, /极端|上限|隐患/],
  D: [/迁移/, /延伸/],
};

export function buildAnswerMap(
  type: string,
  slug: string,
  headings: Heading[],
): Record<string, AnswerRef> {
  const rules = { ...GENERIC, ...(TYPE_RULES[type] ?? {}) };
  const usable = headings.filter((h) => h.depth >= 2 && h.depth <= 3);
  const map: Record<string, AnswerRef> = {};

  // 兜底：匹配不到就从第一个正文章节开始（保证每个题组都有去处）
  const firstBody = usable.find((h) => h.depth === 2 && !/评分点|自评/.test(h.text)) ?? usable[0];

  for (const [letter, patterns] of Object.entries(rules)) {
    for (const re of patterns) {
      const hit = usable.find((h) => re.test(h.text));
      if (hit) {
        map[letter] = { href: u(`/cases/${slug}#${hit.slug}`), label: hit.text };
        break;
      }
    }
    if (!map[letter] && firstBody) {
      map[letter] = { href: u(`/cases/${slug}#${firstBody.slug}`), label: firstBody.text };
    }
  }
  return map;
}
