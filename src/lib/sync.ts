import { api, ApiError } from './account';
import { getBreakpoints, type Breakpoint } from './store';
import { getMyCases, type MyCase } from './myCases';

export type SyncKind = 'progress' | 'breakpoints' | 'cases';
export const SYNC_KINDS: SyncKind[] = ['progress', 'breakpoints', 'cases'];

const KEYS: Record<SyncKind, string> = {
  progress: 'jbs:progress',
  breakpoints: 'jbs:breakpoints',
  cases: 'jbs:myCases',
};

type ProgressMap = Record<string, { readAt?: number; quiz?: { total: number; stuck: number; at: number } }>;

/* ---------------- 合并：冲突按「字段取新、集合并集」 ---------------- */

export function mergeProgress(a: ProgressMap, b: ProgressMap): ProgressMap {
  const out: ProgressMap = { ...a };
  for (const [slug, pb] of Object.entries(b)) {
    const pa = out[slug] ?? {};
    const readAt = Math.max(pa.readAt ?? 0, pb.readAt ?? 0) || undefined;
    const qa = pa.quiz, qb = pb.quiz;
    const quiz = !qa ? qb : !qb ? qa : (qb.at > qa.at ? qb : qa);
    out[slug] = { ...pa, ...pb, ...(readAt ? { readAt } : {}), ...(quiz ? { quiz } : {}) };
  }
  return out;
}

/** 断点：按 id 并集；同 id 冲突取「最近复习过的」那条（下一个复习时间跟着它走） */
export function mergeBreakpoints(a: Breakpoint[], b: Breakpoint[]): Breakpoint[] {
  const map = new Map<string, Breakpoint>();
  for (const x of [...a, ...b]) {
    const cur = map.get(x.id);
    if (!cur) { map.set(x.id, x); continue; }
    const newer = (x.lastReviewedAt ?? x.createdAt) > (cur.lastReviewedAt ?? cur.createdAt) ? x : cur;
    const older = newer === x ? cur : x;
    map.set(x.id, {
      ...newer,
      status: newer.status,                    // 状态以更新的一次决定（fixed 也算一次决策）
      reviewCount: Math.max(x.reviewCount ?? 0, cur.reviewCount ?? 0),
      nextReviewAt: Math.max(x.nextReviewAt ?? 0, cur.nextReviewAt ?? 0) || undefined,
      answerHref: newer.answerHref ?? older.answerHref,
      answerLabel: newer.answerLabel ?? older.answerLabel,
    });
  }
  return [...map.values()].sort((x, y) => y.createdAt - x.createdAt);
}

/** 我的案例：按 lid 并集；同 lid 取 createdAt 更新的 */
export function mergeCases(a: MyCase[], b: MyCase[]): MyCase[] {
  const map = new Map<string, MyCase>();
  for (const x of [...a, ...b]) {
    const cur = map.get(x.lid);
    if (!cur || (x.createdAt ?? 0) > (cur.createdAt ?? 0)) map.set(x.lid, x);
  }
  return [...map.values()].sort((x, y) => (y.createdAt ?? 0) - (x.createdAt ?? 0));
}

/* ---------------- 本地读写 ---------------- */

function readLocal(kind: SyncKind): unknown {
  try {
    const raw = localStorage.getItem(KEYS[kind]);
    if (!raw) return kind === 'progress' ? {} : [];
    return JSON.parse(raw);
  } catch {
    return kind === 'progress' ? {} : [];
  }
}

function writeLocal(kind: SyncKind, value: unknown): void {
  localStorage.setItem(KEYS[kind], JSON.stringify(value));
}

function mergeByKind(kind: SyncKind, a: unknown, b: unknown): unknown {
  if (kind === 'progress') return mergeProgress((a ?? {}) as ProgressMap, (b ?? {}) as ProgressMap);
  if (kind === 'breakpoints') return mergeBreakpoints((a ?? []) as Breakpoint[], (b ?? []) as Breakpoint[]);
  return mergeCases((a ?? []) as MyCase[], (b ?? []) as MyCase[]);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/* ---------------- 同步：先拉 → 合并 → 再推（带版本） ---------------- */

export interface KindResult {
  kind: SyncKind;
  /** 合并后本地的条数 */
  count: number;
  /** 服务端版本 */
  version: number;
  action: '已推送' | '已拉取' | '已合并推送' | '无变化';
}

export async function syncAll(): Promise<KindResult[]> {
  const results: KindResult[] = [];
  for (const kind of SYNC_KINDS) {
    const empty = kind === 'progress' ? {} : [];
    const local = readLocal(kind);
    let server = await api<{ kind: string; payload: unknown | null; version: number }>(`/api/sync/${kind}`);
    let serverPayload = server.payload ?? empty;
    let merged = mergeByKind(kind, local, serverPayload) as never;
    const localChanged = !same(merged, local);
    const serverChanged = !same(merged, serverPayload);
    let action: KindResult['action'] = '无变化';

    if (serverChanged) {
      action = localChanged ? '已合并推送' : '已推送';
      try {
        const put = await api<{ version: number }>(`/api/sync/${kind}`, {
          method: 'PUT',
          body: { baseVersion: server.version, payload: merged },
        });
        server = { kind, payload: merged, version: put.version };
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409) throw e;
        // 别人先改了：用 409 带回来的服务端副本再合并一次，然后重试
        const srv = (e.body as { server?: { payload: unknown; version: number } }).server;
        if (!srv) throw e;
        merged = mergeByKind(kind, merged, srv.payload ?? empty) as never;
        const put = await api<{ version: number }>(`/api/sync/${kind}`, {
          method: 'PUT',
          body: { baseVersion: srv.version, payload: merged },
        });
        server = { kind, payload: merged, version: put.version };
        action = '已合并推送';
      }
    } else if (localChanged) {
      action = '已拉取';
    }

    writeLocal(kind, merged);
    const count = kind === 'progress'
      ? Object.keys(merged as object).length
      : (merged as unknown[]).length;
    results.push({ kind, count, version: server.version, action });
  }
  return results;
}

/** 未登录时也能用的本地计数（账号页展示用） */
export function localCounts(): Record<SyncKind, number> {
  return {
    progress: Object.keys(readLocal('progress') as object).length,
    breakpoints: getBreakpoints().length,
    cases: getMyCases().length,
  };
}
