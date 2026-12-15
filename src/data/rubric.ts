export interface RubricItem {
  id: string;
  text: string;
  /** 做到了 = 1 分 */
}
export interface RubricStage {
  id: string;
  code: string;
  title: string;
  weight: number;
  items: RubricItem[];
  /** 弱在这一档时，回去看哪里 */
  fix: { label: string; href: string };
}

export const RUBRIC: RubricStage[] = [
  {
    id: 's1',
    code: 'S1',
    title: '定性：找到唯一不可让的约束',
    weight: 15,
    items: [
      { id: 's1a', text: '说出了「唯一不可让」的约束（不是罗列所有要求）' },
      { id: 's1b', text: '主动说了「我放弃什么」' },
      { id: 's1c', text: '这个定性真的决定了后面的架构走向（不是说完就忘）' },
    ],
    fix: { label: '01 五步推导法', href: '/principles/derivation' },
  },
  {
    id: 's2',
    code: 'S2',
    title: '定量：三个数落纸',
    weight: 15,
    items: [
      { id: 's2a', text: '给的是峰值，不是均值' },
      { id: 's2b', text: '算了数据量，并据此判断「要不要分片」' },
      { id: 's2c', text: '说了时效要求（决定能不能异步）' },
    ],
    fix: { label: '07 容量估算', href: '/principles/capacity' },
  },
  {
    id: 's3',
    code: 'S3',
    title: '找塌陷点：只修第一个崩的',
    weight: 20,
    items: [
      { id: 's3a', text: '先给了 v0（最笨但正确的实现）' },
      { id: 's3b', text: '指出了第一个崩点，并说出机制（不是列举所有可能）' },
      { id: 's3c', text: '说了「我第一刀不是 X，而是 Y」' },
    ],
    fix: { label: '01 五步推导法 · S3', href: '/principles/derivation' },
  },
  {
    id: 's4',
    code: 'S4',
    title: '加固：一次加一个手段，每次都说代价',
    weight: 25,
    items: [
      { id: 's4a', text: '每一层都说了「换到什么收益」' },
      { id: 's4b', text: '每一层都说了「付出什么代价」' },
      { id: 's4c', text: '说了「为什么此时才需要它」（触发条件）' },
      { id: 's4d', text: '主动说了「这里不需要」某个重型方案' },
    ],
    fix: { label: '02 手段—代价字典', href: '/principles/tradeoff' },
  },
  {
    id: 's5',
    code: 'S5',
    title: '失效剧本：它挂了会怎样',
    weight: 15,
    items: [
      { id: 's5a', text: '说了每个组件挂了系统「退化成什么」' },
      { id: 's5b', text: '降级方向更保守（不回源 / 不放行）' },
      { id: 's5c', text: '说了用户此刻看到什么' },
    ],
    fix: { label: '01 五步推导法 · S5', href: '/principles/derivation' },
  },
  {
    id: 's6',
    code: '收尾',
    title: '表达与收尾',
    weight: 10,
    items: [
      { id: 's6a', text: '前 5 分钟说完了 S1 + S2' },
      { id: 's6b', text: '提到的每个技术名词，都能说出它的代价' },
      { id: 's6c', text: '主动交出一个可深挖的方向（把追问引到自己擅长处）' },
      { id: 's6d', text: '被质疑时：能承认 + 能兜住 + 能被推翻' },
    ],
    fix: { label: '02-playbook · 45 分钟脚本', href: '/playbook/01-45分钟脚本' },
  },
];

/** 扣分项：出现即扣 5 分（最多扣 25） */
export const PENALTIES: { id: string; text: string }[] = [
  { id: 'p1', text: '没定义约束就直接给方案' },
  { id: 'p2', text: '只谈技术不谈数字' },
  { id: 'p3', text: '说了「缓存挂了就回源数据库」' },
  { id: 'p4', text: '说了「加机器/加缓存就行」' },
  { id: 'p5', text: '被追问就改口、没有判据' },
  { id: 'p6', text: '把「不确定」说成「肯定」' },
];

export const PENALTY = 5;
export const PENALTY_CAP = 25;

export function scoreOf(checked: Record<string, boolean>, penalties: Record<string, boolean>) {
  const stages = RUBRIC.map((s) => {
    const hit = s.items.filter((i) => checked[i.id]).length;
    const pct = Math.round((hit / s.items.length) * 100);
    return { id: s.id, code: s.code, title: s.title, hit, total: s.items.length, pct, weight: s.weight };
  });
  const weighted = stages.reduce((sum, st) => sum + (st.pct / 100) * st.weight, 0);
  const penaltyCount = PENALTIES.filter((p) => penalties[p.id]).length;
  const penalty = Math.min(penaltyCount * PENALTY, PENALTY_CAP);
  const total = Math.max(0, Math.round(weighted - penalty));
  const weakest = [...stages].sort((a, b) => a.pct - b.pct)[0];
  return { stages, total, penalty, penaltyCount, weakest };
}

export function levelOf(total: number): string {
  if (total >= 85) return '高级：能设计、能取舍';
  if (total >= 70) return '准高级：知道边界';
  if (total >= 50) return '中级：知道方案';
  return '需要重练：还是背答案';
}
