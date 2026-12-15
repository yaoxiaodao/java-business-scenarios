/** 两个正交维度：题型（决定推导模板）× 维度（决定问题发生在哪一层） */

export const TYPES = {
  design: { label: '设计题', note: '如何设计 X —— 考取舍与推导', template: 'S1 定性 → S5 失效剧本' },
  diagnose: { label: '排查题', note: '线上出了问题怎么查 —— 考定位路径', template: '止血 → 分流 → 定位 → 根因 → 预防' },
  pitfall: { label: '陷阱题', note: '能跑但错了 —— 考边界与机制', template: '错误写法 → 为什么错 → 触发条件 → 正确写法' },
  model: { label: '建模题', note: '数据怎么建 —— 考正确性', template: '约束 → 模型 → 算法 → 边界 → 反例' },
  scenario: { label: '综合题', note: '真实作战 —— 考跨原理的组合与冲突', template: '拆解 → 组合 → 取舍 → 交付 → 评审' },
} as const;

export type CaseType = keyof typeof TYPES;

export const TYPE_ORDER: CaseType[] = ['design', 'diagnose', 'pitfall', 'model', 'scenario'];

/** 维度顺序 = 《08 业务场景地图》的顺序 */
export const LAYERS = {
  business: '业务层',
  persistence: '持久层',
  middleware: '中间件',
  integration: '接口与集成',
  runtime: '运行时与稳定性',
  security: '安全',
  quality: '工程质量',
  overview: '综合',
} as const;

export const LAYER_ORDER = Object.keys(LAYERS) as (keyof typeof LAYERS)[];

export const layerLabel = (k: string) => (LAYERS as Record<string, string>)[k] ?? k;
export const typeInfo = (k: string) => (TYPES as Record<string, { label: string; note: string; template: string }>)[k] ?? { label: k, note: '', template: '' };
