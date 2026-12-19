#!/usr/bin/env node
/**
 * 批量给 questions.md 注入「参考答案」块（幂等：已有答案的题会跳过）。
 *
 * 用法：
 *   node scripts/add-answers.mjs answers.json
 *
 * answers.json 结构（key 是案例目录名，数组按题目顺序对应）：
 * {
 *   "002-shorturl": ["答案1", "答案2", ...]
 * }
 *
 * 写入格式（缩进 3 空格 + <details>，编辑器/Gitee 预览时也是折叠的）：
 *   1. 题目
 *
 *      <details><summary>参考答案</summary>
 *
 *      答案正文
 *
 *      </details>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const file = process.argv[2];
if (!file) {
  console.error('用法: node scripts/add-answers.mjs answers.json');
  process.exit(1);
}

const data = JSON.parse(readFileSync(file, 'utf8'));

const dirs = execSync('git -c core.quotepath=false ls-files -z "01-cases/**/questions.md"', {
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);

let touched = 0;
let added = 0;

for (const [key, answers] of Object.entries(data)) {
  const path = dirs.find((p) => p.includes(`/${key}/`));
  if (!path) {
    console.error(`✗ 找不到案例目录：${key}`);
    continue;
  }
  const lines = readFileSync(path, 'utf8').split('\n');

  // 收集题目行号
  const itemIdx = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\d+\.\s+/.test(lines[i])) itemIdx.push(i);
  }
  if (itemIdx.length !== answers.length) {
    console.error(`✗ ${key}: 题目 ${itemIdx.length} 道，答案 ${answers.length} 条，跳过`);
    continue;
  }

  // 从后往前插，避免行号偏移
  let cnt = 0;
  for (let k = itemIdx.length - 1; k >= 0; k--) {
    const i = itemIdx[k];
    // 已有答案：题目后紧跟缩进行
    let j = i + 1;
    while (j < lines.length && lines[j].trim() === '') j++;
    if (j < lines.length && /^\s{3,}\S/.test(lines[j])) continue;

    const body = answers[k].trim().split('\n');
    const block = [
      '',
      '   <details><summary>参考答案</summary>',
      '',
      ...body.map((l) => (l.trim() === '' ? '' : '   ' + l)),
      '',
      '   </details>',
      '',
    ];
    lines.splice(i + 1, 0, ...block);
    cnt++;
  }

  if (cnt) {
    writeFileSync(path, lines.join('\n'));
    touched++;
    added += cnt;
  }
  console.log(`✓ ${key}: 新增 ${cnt} 条答案${cnt === answers.length ? '' : `（已有 ${answers.length - cnt} 条）`}`);
}

console.log(`\n完成：${touched} 个文件，共新增 ${added} 条答案`);
