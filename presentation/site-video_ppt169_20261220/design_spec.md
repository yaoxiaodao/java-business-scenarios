<!-- ppt-master-schema: design-spec/v1 -->
# site-video - Design Spec

## I. Project Information

| Item | Value |
| --- | --- |
| Project Name | site-video（站点介绍视频 · 12 页） |
| Canvas Format | PPT 16:9 (1280×720) |
| Page Count | 12 |
| Primary Language | zh-CN |
| Target Audience | 想从中级冲高级的 Java 后端工程师（1–5 年经验），业务场景题没底，没接触过大流量场景 |
| Communication Intent | 先解释「高级岗考的是推导链不是答案」，再展示这个静态学习站如何把推导链做成可练的案例、自测、断点与工具，最后给出访问路径与动手第一步 |
| Desired Audience Outcome | 看完知道站点网址、知道它有什么（案例 / 原理 / 自测 / 断点 / 工具页 / AI 拆解）、知道第一步该做什么（打开 001 秒杀 → 自测） |
| Core Message / Ask / Action | 面试高级岗考的不是答案，是推导链；这个站把推导链做成了 71 个可自测的案例——打开就能练 |
| Delivery Context | 录屏/剪辑视频（B站 + 抖音，16:9 横屏），无现场讲者；作者按讲稿配音、自行剪辑；无外部时长硬约束，目标 5–7 分钟 |
| Artifact Afterlife | 作为系列视频底稿与项目介绍素材，可复用为项目 README 的图文版 |
| Reading Mode | presentation |
| Content Strategy | balanced：以站点真实内容为事实底线，按「痛点 → 方法 → 产物 → 行动」重组为 12 页叙事；不新增站点没有的功能与数字 |
| Design Style | 暖纸编辑风（依据站点本身的暖纸配色与宋体标题），instructional 叙事骨架 |
| AI Image Acquisition Path | not applicable |
| Generation Mode | continuous |
| Spec Refinement | disabled |
| Speaker Notes | enabled — 视频需要逐页讲稿（用户要求「给出讲解文稿」） |
| Custom Animations | disabled — 剪辑时加动效，PPT 保持静态分镜 |
| Narration Audio | disabled — 作者本人录音 |
| Created Date | 2026-12-20 |

## II. Canvas Specification

| Property | Value |
| --- | --- |
| Format | PPT 16:9 |
| Dimensions | 1280 × 720 |
| viewBox | `0 0 1280 720` |
| Margins | 左右 80，上 64，下 56 |
| Content Area | 1120 × 600 |

## III. Visual Theme

### Theme Style

- **Mode**: instructional
- **Visual style**: editorial
- **Theme**: 暖纸编辑风——米白纸面、深锈红强调、宋体标题 + 黑体正文、细线分隔与栏式排版；像一本印在纸上的技术小册，而不是科技蓝 PPT
- **Tone**: 克制、笃定、讲清楚；不喊口号，用事实和数字说话
- **Cross-page motif**: 左上角的细竖条 + 编号（01/12）作为页码式书眉，只在正文页出现；封面与尾页不带

### Color Scheme

| Role | HEX | Purpose |
| --- | --- | --- |
| Background | #FBF6ED | 纸面底色（与站点一致） |
| Secondary background | #F4ECDD | 卡片 / 分区底 |
| Primary | #A4380F | 深锈红：主强调、关键数字、标题竖条 |
| Accent | #C97A15 | 琥珀：次级强调、步骤编号、渐变 |
| Secondary accent | #266A4A | 墨绿：正向 / 对勾 / 「好」的一侧 |
| Body text | #171310 | 正文 |
| Secondary text | #6B5E50 | 注释、说明、脚注 |
| Divider | #DFD2BC | 分隔线、细边框 |

## IV. Typography System

### Font Plan

| Role | Character (Reference) | Primary | English if non-English | Fallback tail |
| --- | --- | --- | --- | --- |
| Title | 宋体骨架，书卷气，字重靠字号撑 | SimSun | Georgia | SimSun |
| Body | 中性黑体，屏幕可读 | Microsoft YaHei | Segoe UI | Microsoft YaHei |

- **Display stack**: SimSun, Georgia
- **Title stack**: SimSun, Georgia
- **Body stack**: Microsoft YaHei, Segoe UI
- **Data stack**: Georgia, Consolas
- **Role rationale**: 「Data」用于大数字与代码片段（等宽数字 + 拉丁），与中文正文区分；其余角色沿用 Title / Body 两套字族。

### Font Size Hierarchy

| Purpose | Anchor Size (px) |
| --- | ---: |
| cover_title | 82 |
| title | 46 |
| subtitle | 34 |
| lead | 32 |
| body | 26 |
| annotation | 20 |
| footnote | 16 |
| hero | 104 |
| data | 40 |

## V. Layout Principles

### Deck-wide Direction

- **Hierarchy direction**: 先看见一个主张（标题或大数字），再顺着栏位读证据；强调只给关键数字与关键词
- **Composition tendency**: 左对齐栏式版面 + 细线分隔；数字页用超大数字做视觉锚；流程页用水平序列
- **Cross-page continuity**: 同一套页边距、同一竖条强调、同一细分隔线；封面/尾页用满版色块，正文页用纸面
- **Spacing posture**: 正文页偏密（信息型），每 3–4 页安排一页留白呼吸
- **Spacing anchors**: page margin 80、block gap 28、column gutter 36、corner radius 14、body leading 40

## VI. Icon Usage Specification

- **Primary bundled library**: none

| Icon Path | Suitable Scenarios |
| --- | --- |

## VIII. Image Resource List

| Filename | Dimensions | Ratio | Purpose | Type | Image pattern | Crop Policy | Acquire Via | Status | Reference | text_policy | page_role |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |

## IX. Content Outline

### Part 1: 钩子（为什么练这个）

#### Slide 01 - 封面

- **Audience move**: 不知道有这个站 → 被一句主张勾住，记住名字与网址
- **Relationships**: 主张（大字）与站点身份（名称 + 网址）为「主—属」关系；三个短语为并列证据
- **Composition**: 满版深锈红纸面 + 大号宋体主张；右下角细线署名式站点信息
- **Cover impact**: 钩子「面试高级岗，考的不是答案，是推导链」；下方站点名与网址
- **Title**: 面试高级岗，考的不是答案，是推导链
- **Core message**: 技术问题被 AI 抹平后，高级岗的分野是「能不能做取舍」——这门手艺可以练
- **Content**: 主张句 · 站点名「Java 业务场景 · 思维训练库」· 网址 · 三个短语：71 个案例 / 33 条原理 / 1176 条追问
- **page_rhythm**: anchor

#### Slide 02 - 中级与高级的分野

- **Audience move**: 知道自己差在哪 → 认出自己现在就是左边那一列
- **Relationships**: 左右两栏为对比（中级回答 vs 高级回答）；四行逐项对照
- **Composition**: 对称两栏，左灰右红强调；每行一条对照
- **Title**: 中级给方案，高级先问约束
- **Core message**: 差别不在知道多少技术名词，而在推导是否可见、是否可辩护
- **Content**: 入口 直接给方案 / 先问规模·读写比·一致性·SLA · 过程 一步到终态 / v0→找塌陷点→逐步加固 · 深度 讲名词 / 讲为什么此时需要与代价 · 收尾 讲完就停 / 主动说失效与降级
- **page_rhythm**: dense

#### Slide 03 - 这个站是什么

- **Audience move**: 感到「这是正经东西」→ 记住四个数字
- **Relationships**: 一句话定义 + 三个数字为「主张—量化证据」关系
- **Composition**: 超大数字横排（三个），上方一句话定义，留白多
- **Title**: 把「推导链」做成可以练的题
- **Core message**: 这不是笔记库，是练推导的训练场：案例、原理、追问、工具都由同一套契约驱动
- **Content**: 一句话：每个案例都要求写清——把数字落纸 · 说出手段的代价 · 说清失效时退化成什么 · 三个数字：71 案例 / 33 原理 / 1176 条追问
- **page_rhythm**: breathing

### Part 2: 怎么练（核心机制）

#### Slide 04 - 五步推导法

- **Audience move**: 学会一个能套任何陌生场景的框架 → 想看看它在案例里怎么用
- **Relationships**: 五个步骤为顺序关系（S1→S5），每步带一句判据
- **Composition**: 横向五步序列（箭头/箭头带），每步下方一行说明；第 3 步做焦点
- **Title**: 五步推导法：陌生场景也能现场推
- **Core message**: 任何系统设计题都从「唯一不可让的约束」开始，只修第一个塌陷点，一次只加一个手段，最后说失效
- **Content**: S1 定性（唯一不可让的约束）· S2 定量（峰值QPS / 数据量 / 时效）· S3 找塌陷点（v0 第一个崩在哪）· S4 单手段加固（换到什么 / 付出什么）· S5 失效剧本（退化成什么 / 兜底）
- **page_rhythm**: dense

#### Slide 05 - 案例长什么样

- **Audience move**: 知道一页案例怎么读 → 知道「半留白」是为了逼自己想
- **Relationships**: 左侧「半留白」卡片与右侧「自测」卡片为并列的两步；卡片内为上下层级
- **Composition**: 左右两张卡：左=案例结构（S1–S3 已写，S4/S5 折叠），右=自测（30 秒计时 + 参考答案 + 卡住了）
- **Title**: 案例是半留白的：先自己推，再对照
- **Core message**: 半留白的 S4/S5 折叠起来；读完立刻自测，答不出的自动进入断点清单
- **Content**: 案例结构：S1 定性 → S2 定量 → S3 找塌陷点 →（折叠）S4 单手段加固 / S5 失效剧本 · 自测：30 秒口述计时 · 看参考答案（默认收起）· 卡住了 → 记入断点清单
- **page_rhythm**: dense

#### Slide 06 - 断点清单与间隔重复

- **Audience move**: 明白「复习入口是断点而不是重读」→ 愿意开始做第一步
- **Relationships**: 「卡住了 → 断点 → 间隔重复 → 清掉」为顺序闭环；右侧时间轴 1/3/7/15/30/60 天为递进
- **Composition**: 左：三步流程；右：一条带节点的时间轴（间隔重复）；底部一句总结
- **Title**: 答不出的题，才是你该复习的题
- **Core message**: 断点清单是唯一复习入口，按 1/3/7/15/30/60 天间隔重复，答不上就回到 1 天
- **Content**: 自测点「卡住了」→ 自动进断点清单（带答案定位）· 间隔重复：1 → 3 → 7 → 15 → 30 → 60 天 · 「还是不行」回到 1 天重新学 · 清掉即移出队列
- **page_rhythm**: dense

#### Slide 07 - 五类题型

- **Audience move**: 意识到「设计题只是四类里的一种」→ 想起自己被问倒的那类是哪种
- **Relationships**: 五张卡为并列关系（设计 / 排查 / 陷阱 / 建模 / 综合），各带「考什么 + 模板」
- **Composition**: 上三下二的两行卡组；每卡：题型 + 一句考什么 + 模板前缀
- **Title**: 五种题型，五种答题模板
- **Core message**: 设计、排查、陷阱、建模、综合——每一类都有固定模板，答错题型比答错内容更扣分
- **Content**: 设计题 S1–S5 · 排查题 止血→分流→定位→根因→预防 · 陷阱题 为什么错→何时必现→正确写法 · 建模题 约束→模型→边界→反例 · 综合题 拆解→组合→取舍→交付→评审
- **page_rhythm**: dense

### Part 3: 站里还有什么（资产与工具）

#### Slide 08 - 原理层与双向索引

- **Audience move**: 知道站里有一套「可复用的方法论」→ 明白它不会越用越乱
- **Relationships**: 九个类目为分组关系；「原理 ↔ 案例」为双向链接；缺口表为反馈
- **Composition**: 九类目排成横向分组带（编号 01–09）；下方一行双向索引示意图
- **Title**: 33 条原理，九个问题域，双向索引
- **Core message**: 每条原理都登记「被哪些案例验证」，每个案例登记「用到哪几条原理」——覆盖率显示的是缺口而不是成绩
- **Content**: 九域：思维方法 / 流量与稳定 / 数据与一致 / 业务与领域 / 存储与性能 / 变更与工程 / 安全与对抗 / 并发与运行时 / 数据库与事务 · 双向索引 · 覆盖率：0 悬空引用
- **page_rhythm**: dense

#### Slide 09 - 六个工具页

- **Audience move**: 发现除案例外还有「面试前 10 分钟能用的东西」
- **Relationships**: 六个工具为并列关系，各一句用途
- **Composition**: 两行三列六格；每格：名称 + 一句用途
- **Title**: 六个工具页：从速查到模拟面试
- **Core message**: 速查卡、横向对比表、术语表、场景地图、训练计划、模拟面试评分——覆盖「学 / 查 / 练 / 评」四个动作
- **Content**: 速查卡（33 条一句话原则 + 判据，可打印）· 横向对比表（库存扣减 / 一致性方案 / 缓存三兄弟）· 术语表（80+ 术语，全站可搜）· 场景地图（题型 × 维度缺口）· 训练计划（4 周一轮）· 模拟面试评分（六档权重 + 扣分项）
- **page_rhythm**: dense

#### Slide 10 - AI 拆解未收录的场景

- **Audience move**: 解决「我遇到的场景站里没有」的顾虑 → 知道已有解
- **Relationships**: 三步为顺序关系（拆解 → 正文 → 自测）；旁注「校验 + 我的案例」为结果
- **Composition**: 三步流程横排 + 下方两条结果说明（站内校验 / 存入我的案例）
- **Title**: 遇到站里没有的场景？让 AI 按这套方法论拆
- **Core message**: 先拆解再追问（带备选答案）→ 只生成正文 → 你决定要不要出自测题；生成后过一遍站内校验
- **Content**: 拆解+追问（每题 2–4 个备选）· 只生成正文（S1–S5 + 迁移提示）· 自测题分两批（A/B、C/D）· 站内校验：章节 / 题数 / 答案 / 原理 id / 禁用句 · 存入「我的案例」，可自测、可导出 · BYOK：Key 只存浏览器本地
- **page_rhythm**: dense

#### Slide 11 - 内容即源码

- **Audience move**: 技术观众认可「这套东西是活的」→ 相信它能持续长
- **Relationships**: 三个「源」与三个「自动产物」为映射关系（Markdown → 页面 / 检索 / 双向索引 / AI 语料）
- **Composition**: 左源右果的映射图：Markdown（frontmatter）→ 四类产物；底部一行技术栈
- **Title**: 内容即源码：写一篇 Markdown，站点自己长出页面
- **Core message**: 站点只是渲染层与记忆层：Markdown 是唯一真实源，新增原理/案例后重新构建，AI 语料自动认得，无需改代码
- **Content**: 唯一真实源：00-principles / 01-cases 的 Markdown + frontmatter · 自动产出：案例页 / 自测 / 搜索索引 / 双向索引 / corpus.json（AI 提示词）· 技术栈：Astro + Vue 岛屿 + 纯静态 + localStorage · 部署：GitHub Pages + Actions
- **page_rhythm**: breathing

### Part 4: 行动

#### Slide 12 - 怎么开始

- **Audience move**: 有明确的第一步 → 打开网址
- **Relationships**: 三步行进为顺序关系；网址与 CTA 为终点
- **Composition**: 左：三步（第 0 阶段精读 001 → 自测 → 只补断点）；右：大号网址 + 一句邀请
- **Closing impact**: 收束句——「今天就开始：打开 001 秒杀，读到 S3 就停，然后去自测」；网址做最大字
- **Title**: 今天就能开始：读一篇，测一次
- **Core message**: 打开网址 → 001 秒杀只读到 S3 → 去做一次自测，你会得到自己的第一个断点
- **Content**: 三步：精读 001（只读到 S3）· 去做自测 · 只补断点 · 网址 https://yaoxiaodao.github.io/java-business-scenarios/ · 开源 / 可自部署
- **page_rhythm**: anchor

## X. Speaker Notes Requirements

- **Generation**: enabled
- **Filename**: match each SVG filename under `notes/`
- **Content**: 逐页口播讲稿（中文），与幻灯片语义单元对齐；由作者本人按稿配音。讲稿在 `notes/total.md` 中冻结，风格为「讲解 + 轻度安利」，面向 B站/抖音观众，句子短、能直接念
- **Total duration**: 约 6 分钟（12 页，平均 25–35 秒/页）
- **Notes style**: conversational
- **Presentation purpose**: 介绍站点功能并引导访问与动手
