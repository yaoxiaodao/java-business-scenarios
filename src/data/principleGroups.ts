/**
 * 原理层的七个类目 —— 每个类目是一个「问题域」，不是一次性的清单。
 * 新原理先问：它回答哪一个问句？答不上来 → 说明它该被合并或还没想清。
 */
export interface PrincipleGroup {
  id: string;
  label: string;
  question: string;
  /** 放什么（边界） */
  scope: string;
  /** 未来可容纳（扩展性） */
  future: string;
  order: number;
}

export const PRINCIPLE_GROUPS: PrincipleGroup[] = [
  {
    id: 'method',
    order: 1,
    label: '思维与方法',
    question: '怎么想、怎么答',
    scope: '通用推导 / 拆解 / 排查 / 权衡 / 陷阱识别',
    future: '估算方法、复盘方法、优先级模型、表达结构、学习法',
  },
  {
    id: 'stability',
    order: 2,
    label: '流量与稳定',
    question: '扛不扛得住',
    scope: '容量·成本 / 排队·背压 / 限流熔断降级 / 可观测 / 容灾多活 / 压测与容量验证',
    future: '混沌工程、SLO 与错误预算、自动扩缩容、容量规划、协议与网关（观察项：HTTP/gRPC、连接复用、BFF）',
  },
  {
    id: 'data',
    order: 3,
    label: '数据与一致',
    question: '数据对不对',
    scope: '事务 / 读写一致性 / 对账 / 副本与延迟',
    future: 'CDC 与数据同步、数据质量、离线与实时数仓',
  },
  {
    id: 'domain',
    order: 4,
    label: '业务与领域',
    question: '规则对不对',
    scope: '建模 / 时间 / 幂等·状态机 / 资金账务与清结算',
    future: '定价与优惠分摊、履约、风控规则、领域建模（DDD）',
  },
  {
    id: 'performance',
    order: 5,
    label: '存储与性能',
    question: '快不快、省不省',
    scope: '索引·检索 / 内存与批处理 / 近似计算 / 连接模型',
    future: '数据库内核、压缩与编码、向量检索、序列化选型',
  },
  {
    id: 'evolution',
    order: 6,
    label: '变更与工程',
    question: '改得动吗',
    scope: '分层·边界 / 测试 / 兼容·灰度·上线 / 服务拆分 / 配置与环境 / CI-CD 与制品 / 依赖版本治理',
    future: '重构节奏、架构演进、平台工程、契约与文档、类加载与依赖冲突',
  },
  {
    id: 'security',
    order: 7,
    label: '安全与对抗',
    question: '会不会被打',
    scope: '安全边界 / 权限模型 / 对抗性设计',
    future: '合规与隐私、供应链安全、零信任、反欺诈',
  },
  {
    id: 'concurrency',
    order: 8,
    label: '并发与运行时',
    question: '代码在多线程下对不对',
    scope: '可见性 / 原子性 / 有序性 / 锁 / 线程池与线程模型 / 内存与 GC / 操作系统与容器资源（fd、线程数、磁盘 IO、ulimit、cgroup、OOMKilled）',
    future: '虚拟线程、协程、无锁结构、GC 调优、线程池治理、性能剖析（火焰图）',
  },
  {
    id: 'database',
    order: 9,
    label: '数据库与事务',
    question: '这条 SQL / 这个事务在并发下对不对',
    scope: '事务边界 / 隔离级别 / MVCC / 行锁·间隙锁·死锁 / 乐观悲观锁 / 分片与迁移',
    future: '分库分表中间件、在线 DDL、存储引擎原理、数据库选型',
  },
];

export const GROUP_BY_ID: Record<string, PrincipleGroup> = Object.fromEntries(
  PRINCIPLE_GROUPS.map((g) => [g.id, g]),
);

export const GROUP_IDS = PRINCIPLE_GROUPS.map((g) => g.id);

export function groupLabel(id: string | undefined): string {
  return (id && GROUP_BY_ID[id]?.label) || '未分类';
}
