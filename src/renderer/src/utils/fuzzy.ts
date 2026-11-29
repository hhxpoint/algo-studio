/** 子序列模糊匹配：命令面板与快速打开共用。返回得分，越小越靠前；不匹配返回 null。 */
export function fuzzyScore(query: string, target: string): number | null {
  if (!query) return 0
  const q = query.toLowerCase()
  const t = target.toLowerCase()

  // 连续命中在得分上有明显优势，名字短的目标也有优势
  let qi = 0
  let score = 0
  let lastIndex = -1
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] !== q[qi]) continue
    score += lastIndex === i - 1 ? 0 : 1
    lastIndex = i
    qi++
  }
  if (qi < q.length) return null
  return score * 10 + Math.min(t.length, 120) / 10
}

export function fuzzyFilter<T>(items: T[], query: string, toText: (item: T) => string): T[] {
  if (!query.trim()) return items
  return items
    .map((item) => ({ item, score: fuzzyScore(query.trim(), toText(item)) }))
    .filter((row): row is { item: T; score: number } => row.score !== null)
    .sort((a, b) => a.score - b.score)
    .map((row) => row.item)
}
