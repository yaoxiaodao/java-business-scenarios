#!/usr/bin/env node
/**
 * 把构建产物发布到 GitHub Pages（gh-pages 分支）。
 *
 * 用法：
 *   node scripts/deploy-gh.mjs              # 构建 + 发布到 github 远端
 *   node scripts/deploy-gh.mjs --no-push    # 只构建 + 生成本地 gh-pages 提交
 *
 * 说明：
 * - 站点部署在子路径 https://<user>.github.io/<repo>/ → 构建时带 BASE_PATH
 * - 用临时 index 直接写 tree/commit（不动工作区，也不会切分支）
 * - 必须写 .nojekyll：否则 GitHub Pages 的 Jekyll 会忽略 _astro/ 目录
 */
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = 'java-business-scenarios';
const BASE = `/${REPO}/`;
const REMOTE = process.env.GH_REMOTE || 'github';
const BRANCH = 'gh-pages';
const DIST = 'dist';
const NO_PUSH = process.argv.includes('--no-push');

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });

console.log(`▶ 构建（BASE_PATH=${BASE}）…`);
run('npx', ['astro', 'build'], { env: { ...process.env, BASE_PATH: BASE }, stdio: 'inherit' });

if (!existsSync(DIST)) throw new Error('构建产物 dist/ 不存在');
writeFileSync(join(DIST, '.nojekyll'), '');

/* 用临时 index 生成 gh-pages 提交（不动当前工作区） */
const idx = join(tmpdir(), `jbs-gh-index-${Date.now()}`);
const env = { ...process.env, GIT_INDEX_FILE: idx };
run('git', ['--work-tree', DIST, 'add', '-A', '.'], { env });
const tree = run('git', ['write-tree'], { env }).trim();

let parent = [];
try {
  const prev = run('git', ['rev-parse', '--verify', `refs/heads/${BRANCH}`]).trim();
  if (prev) parent = ['-p', prev];
} catch {
  /* 还没有 gh-pages 分支 */
}

const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
const msg = `deploy: gh-pages ${stamp}`;
const commit = run('git', ['commit-tree', tree, ...parent, '-m', msg]).trim();
run('git', ['update-ref', `refs/heads/${BRANCH}`, commit]);

try {
  rmSync(idx, { force: true });
} catch {
  /* ignore */
}

console.log(`✓ 已生成 gh-pages 提交 ${commit.slice(0, 7)}（${DIST} → ${BRANCH}，含 .nojekyll）`);

if (!NO_PUSH) {
  console.log(`▶ 推送到 ${REMOTE} ${BRANCH}…`);
  run('git', ['push', `${REMOTE}`, `${BRANCH}`, '--force', '--no-verify'], { stdio: 'inherit' });
  console.log('✓ 推送完成');
  console.log(`\n站点地址：https://yaoxiaodao.github.io/${REPO}/`);
  console.log('首次需要：GitHub 仓库 → Settings → Pages → Source 选「Deploy from a branch」→ 分支 gh-pages / (root) → Save');
}
