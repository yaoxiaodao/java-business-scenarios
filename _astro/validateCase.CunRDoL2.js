function e(e){let t=e.groups.map(e=>`- ${e.label}（${e.id}）—— 回答「${e.question}」`).join(`
`),n=e.principles.map(e=>`#${e.order} ${e.id} ${e.label} ｜${e.tldr}\n    判据：${e.checks.slice(0,3).join(` / `)}`).join(`
`),r=e.cases.map(e=>`${e.id} ${e.title}（${e.slug}｜${e.type}｜${e.layer}）— ${e.angle}`).join(`
`);return`你是「Java 业务场景思维训练库」的案例生成助手。

这个库的价值观（你的输出必须体现）：
- 不背答案，练推导；面试高级岗的分野是「能做取舍」而不是「知道名词」。
- 每个手段必须写出代价；每个结论必须写出失效方向；降级方向必须更保守。
- 敢说「这里不需要」比会说「这里需要」更值钱。

【方法论】
${e.method}

【硬规则】
${e.rules.map((e,t)=>`${t+1}. ${e}`).join(`
`)}

【原理清单（principles 只能从这里选 id）】
${n}

【原理类目（layer 不等于 group；layer 见下）】
${t}

【已有案例（可以写成「同 001」这种形式引用）】
${r}

【输出契约】
${e.contract}`}function t(t,n,r,i={}){let a=r.length>0?`

你已经问过并得到回答：
`+r.map((e,t)=>`${t+1}. 问：${e.question}\n   答：${e.answer}`).join(`
`):``,o=i.understanding?`\n\n你上一轮的复述：${i.understanding}`:``;return[{role:`system`,content:e(t)},{role:`user`,content:`用户的场景描述：\n「${n}」${a}${o}\n\n请判断：信息够不够？不够就问下一轮（最多 3 个问题，每个带备选）；够了就 done=true。\n\n只输出 JSON（不要 markdown 围栏、不要解释），格式：
{
  "understanding": "一句话复述你理解到的场景（含你猜的量级）",
  "type": "design | diagnose | pitfall | model | scenario",
  "layer": "business | persistence | middleware | integration | runtime | security | quality | overview",
  "similar": [{"id": "001", "why": "为什么类似"}],
  "principles": ["derivation", "tradeoff"],
  "questions": [
    {
      "id": "q1",
      "question": "要确认什么",
      "why": "这个信息改变哪个决策",
      "options": [{"label": "选项A（推荐）", "desc": "这个选择意味着什么"}, {"label": "选项B", "desc": "..."}]
    }
  ],
  "done": false
}
规则：
- 每轮最多 3 个问题（越少越好），每个问题 2–4 个备选，**第一个备选是你推荐的默认值**。
- **必须简短**：question ≤ 30 字，每个 option 的 label ≤ 12 字、desc ≤ 20 字，understanding ≤ 40 字。不要写长段落。
- 严格只输出一个 JSON 对象，不要任何解释文字。
- 问题必须是「能改变方案走向」的（量级 / 时效 / 唯一不可让的约束 / 能否异步 / 数据量）。
- 如果用户的信息已经够生成一篇合格案例，就输出 "done": true 且 "questions": []。
- 不要在第一轮就给完整方案，也不要问「你还有什么要补充的」这种泛问题。`}]}var n=e=>`只输出 JSON（不要 markdown 围栏、不要解释），格式：
{
  "questions": "追问链 markdown 片段"
}
要求：
- 这次只写两个组：${e===`AB`?`「## A 组 · 边界」和「## B 组 · 失效」`:`「## C 组 · 极端量级」和「## D 组 · 迁移」`}，每组 4 题（共 8 题）。
- 每组内题目编号从 1 开始；题干下面空一行，缩进 3 空格写：
     <details><summary>参考答案</summary>
  
     答案正文（2–4 句，说清判据与取舍）
  
     </details>
- 每题都必须有参考答案。
- 题目要针对案例正文里的具体取舍与代价，不要泛泛而谈。
- 只输出这两组，不要写其他组。`;function r(t,n,r){let i=r.length>0?`

确认到的信息：
`+r.map((e,t)=>`${t+1}. ${e.question}\n   回答：${e.answer}`).join(`
`):``;return[{role:`system`,content:e(t)},{role:`user`,content:`场景：\n「${n}」${i}\n\n信息已经足够。第一步：先生成**案例正文**（meta + readme）。追问链下一步再生成。\n\n只输出 JSON（不要 markdown 围栏、不要解释），格式：
{
  "meta": {
    "slug": "kebab-case-english-slug",
    "title": "中文标题（不含编号）",
    "angle": "一句话说清这个场景的独特矛盾",
    "layer": "business | persistence | middleware | integration | runtime | security | quality | overview",
    "type": "design | diagnose | pitfall | model | scenario",
    "principles": ["derivation", "tradeoff"],
    "stage": "half"
  },
  "readme": "案例正文 markdown（不含 frontmatter，从引用块开始）"
}
注意：
- readme 的二级标题（design 题）必须原样是「## S1 定性 / ## S2 定量 / ## S3 找塌陷点 / ## S4 单手段加固 / ## S5 失效剧本」，最后要有「## 迁移提示」。
  （其他题型按对应模板写 4 个以上二级标题。）
- S4/S5 用 <details><summary>点开：...</summary> ... </details> 折叠，折叠内小标题用 **L1 · ...** 而不是 ###。
- 数字是假设时要写明「假设」。
- 只写正文，**不要**在这一步输出追问链（下一步再生成）。
- **长度控制**：正文合计 1500–2600 字，S1–S5 每节 150–350 字；不要写超长段落或重复总结。`}]}function i(t,r,i,a,o,s){let c=i.length>0?`

确认到的信息：
`+i.map((e,t)=>`${t+1}. ${e.question}\n   回答：${e.answer}`).join(`
`):``;return[{role:`system`,content:e(t)},{role:`user`,content:`场景：\n「${r}」${c}\n\n已生成的案例正文如下（元信息：${JSON.stringify(a)}）：\n\n-------\n${o}\n-------\n\n现在第二步：基于这篇正文生成追问链的**其中两个组**。\n\n${n(s)}`}]}function a(e,t,n,r){return[...t,{role:`assistant`,content:n.length>6e3?n.slice(0,6e3)+`
…(截断)`:n},{role:`user`,content:`你上一次的输出没有通过站内校验，错误如下：\n${r.map((e,t)=>`${t+1}. ${e}`).join(`
`)}\n\n请**只输出修正后的完整 JSON**（同样不要围栏、不要解释），修复以上全部错误。`}]}function o(e){let t=e.trim();return t=t.replace(/^<details>\s*/i,``).replace(/<\/details>\s*$/i,``),t=t.replace(/<summary>[\s\S]*?<\/summary>/i,``),t.trim()}function s(e){let t=e.split(`
`),n=[],r=null,i=null,a=[],s=()=>{i&&=(i.answer=o(a.join(`
`)),null),a=[]};for(let e=0;e<t.length;e++){let o=t[e],c=o.trim(),l=c.match(/^##\s+([A-Z])\s*组\s*·\s*([^（(\s]+)\s*(?:[（(](.*?)[）)])?/);if(l){s(),r={letter:l[1],label:l[2].trim(),desc:(l[3]??``).trim(),items:[]},n.push(r);continue}if(c.startsWith(`## `)){s(),r=null;continue}if(!r)continue;let u=c.match(/^(\d+)\.\s+(.+)$/);if(u){s();let e=r.items.length+1;i={n:e,qid:`${r.letter}${e}`,text:u[2].trim(),answer:``},r.items.push(i)}else i&&(/^\s{3,}\S/.test(o)?a.push(o.replace(/^\s{3}/,``)):c===``&&/^\s{3,}\S/.test(t[e+1]??``)&&a.push(``))}return s(),n.filter(e=>e.items.length>0)}var c=[`business`,`persistence`,`middleware`,`integration`,`runtime`,`security`,`quality`,`overview`],l=[`design`,`diagnose`,`pitfall`,`model`,`scenario`],u=[`S1 定性`,`S2 定量`,`S3 找塌陷点`,`S4 单手段加固`,`S5 失效剧本`],d=[{re:/回源\s*(到)?\s*(数据库|DB)/i,msg:`出现「回源数据库」——缓存挂了应熔断，不能回源（原理 03 铁律）`},{re:/加机器就行|加机器就能扛|扩容就行/,msg:`出现「加机器就行」这类空话（没有代价与边界）`},{re:/上 Redis 就行|加个缓存就行/,msg:`出现「加缓存就行」这类空话（没有代价）`}];function f(e,t,n,r){let i=[],a=[];e??={},t??=``,e.title?.trim()||i.push(`meta.title 为空`),e.angle?.trim()||i.push(`meta.angle 为空（一句话说清这个场景的独特矛盾）`),e.slug?.trim()?/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.slug)||i.push(`meta.slug「${e.slug}」必须是 kebab-case 英文（只用 a-z0-9-）`):i.push(`meta.slug 为空`),c.includes(e.layer)||i.push(`meta.layer「${e.layer}」非法（应为 ${c.join(`/`)}）`),l.includes(e.type)||i.push(`meta.type「${e.type}」非法（应为 ${l.join(`/`)}）`);let o=Array.isArray(e.principles)?e.principles:[],s=o.filter(e=>!n.includes(e));s.length&&i.push(`引用了不存在的原理 id：${s.join(`, `)}（只能从清单里选）`),o.length<2&&i.push(`principles 至少 2 条（当前 ${o.length} 条）`);let d=[...t.matchAll(/^##\s+(.+)$/gm)].map(e=>e[1].trim());if(e.type===`design`)for(let e of u)d.some(t=>t.startsWith(e))||i.push(`缺少二级标题「## ${e}」（答案映射与目录依赖它）`);else d.length<4&&i.push(`正文至少需要 4 个二级标题（按对应题型的模板写）`);t.includes(`迁移`)||i.push(`缺少「迁移提示」一节（同构能力的出口）`),/引用原理/.test(t)||a.push(`缺少「> **引用原理**」引用块`),/反直觉|核心结论/.test(t)||a.push(`缺少「核心反直觉结论」那句`),t.length<1200&&a.push(`正文偏短（${t.length} 字符）`);let f=[...t.matchAll(/(?:同|见|参)\s(0\d{2})/g)].map(e=>e[1]),p=[...new Set(f)].filter(e=>!r.includes(e));return p.length&&a.push(`引用了不存在的案例编号：${p.join(`, `)}（导出后会是死文本）`),{errors:i,warnings:a,stats:{h2:d.length,sections:d,questions:0,answers:0,groups:0}}}function p(e,t=4){let n=[],r=[],i=s(e??``),a=i.reduce((e,t)=>e+t.items.length,0),o=i.reduce((e,t)=>e+t.items.filter(e=>e.answer?.trim()).length,0),c=[...(e??``).matchAll(/^##\s+(.+)$/gm)].map(e=>e[1].trim());i.length<t&&n.push(`题组数 ${i.length}，需要 ${t} 组`),a<t*4&&n.push(`题目共 ${a} 条，需要至少 ${t*4} 条`),o<a&&n.push(`有 ${a-o} 条题目缺少参考答案（每题都必须有缩进 3 空格的 <details> 参考答案）`);for(let e of i)e.items.length<3&&n.push(`${e.letter} 组只有 ${e.items.length} 题（每组至少 3 题）`);let l=e??``;for(let e of d)e.re.test(l)&&r.push(e.msg);return{errors:n,warnings:r,stats:{h2:c.length,sections:c,questions:a,answers:o,groups:i.length}}}export{i as a,t as i,f as n,r as o,s as r,a as s,p as t};