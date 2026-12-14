/**
 * 案例与题目文件放在同一目录：
 *   01-cases/design/001-seckill/README.md     -> case.id = "design/001-seckill"
 *   01-cases/design/001-seckill/questions.md  -> q.id    = "design/001-seckill/questions"
 * 配对只看「目录路径」，与层级深度、命名规则无关，新增题型目录无需改代码。
 */
export const dirOf = (id: string): string => id.replace(/\/(README|questions)$/, '');

/** 题型 = 第一层目录名（design / diagnose / pitfall / model ...） */
export const typeOf = (id: string): string => id.split('/')[0];

export function findQuestionFile<T extends { id: string }>(
  caseId: string,
  questions: T[],
): T | undefined {
  const dir = dirOf(caseId);
  return questions.find((q) => dirOf(q.id) === dir);
}
