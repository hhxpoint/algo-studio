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

/** 命中字符的下标，走法与 fuzzyScore 完全一致，供界面高亮；不匹配返回空数组。 */
export function fuzzyPositions(query: string, target: string): number[] {
  const q = query.trim().toLowerCase()
  const t = target.toLowerCase()
  // 个别字符转小写后长度会变，下标对不上时宁可不高亮
  if (!q || t.length !== target.length) return []
  const hits: number[] = []
  for (let i = 0; i < t.length && hits.length < q.length; i++) {
    if (t[i] === q[hits.length]) hits.push(i)
  }
  return hits.length === q.length ? hits : []
}
