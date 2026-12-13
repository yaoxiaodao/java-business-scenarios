/**
 * 案例的题目文件与案例本身放在同一个目录里：
 *   01-cases/001-seckill/README.md      -> case.id  = "seckill"（来自 frontmatter slug）
 *   01-cases/001-seckill/questions.md   -> q.id     = "001-seckill/questions"
 * 所以用"目录前缀以 case.id 结尾"来配对，避免依赖目录命名规则。
 */
export function findQuestionFile<T extends { id: string }>(
  caseId: string,
  questions: T[],
): T | undefined {
  return questions.find((q) => q.id.split('/')[0].endsWith(caseId));
}
