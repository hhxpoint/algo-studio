import { defineProblem } from '../define'
import type { Rng } from '../rng'

type Range = [number, number]

/** 把数列和询问写成题目约定的输入格式 */
const ask = (a: number[], ranges: Range[]): string[] => [
  `${a.length} ${ranges.length}`,
  a.join(' '),
  ...ranges.map(([l, r]) => `${l} ${r}`)
]

/** count 个合法的询问 [l, r]，l ≤ r */
const randomRanges = (rng: Rng, n: number, count: number): Range[] =>
  Array.from({ length: count }, () => {
    const l = rng.int(1, n)
    return [l, rng.int(l, n)]
  })

/** 普及- · 前缀和：预处理一次，之后每次询问 O(1) */
export default defineProblem({
  id: 'L008',
  slug: 'range-sum',
  title: '区间求和',
  difficulty: '普及-',
  tags: ['前缀和'],
  timeLimitMs: 1000,
  statement:
    '给定一个长度为 n 的整数数列。\n\n接下来有 q 次询问，每次给出两个位置 l 和 r，问数列中第 l 个数到第 r 个数（包含两端）加起来是多少。',
  inputFormat:
    '第一行两个整数 n 和 q。\n\n第二行 n 个整数 a[1], a[2], …, a[n]。\n\n接下来 q 行，每行两个整数 l 和 r，表示一次询问。\n\n数据范围：1 ≤ n, q ≤ 200000，1 ≤ l ≤ r ≤ n，-1000000000 ≤ a[i] ≤ 1000000000。',
  outputFormat: '输出 q 行，每行一个整数，按输入顺序回答每次询问。',
  hint: '如果每次询问都把区间里的数加一遍，最坏要算 200000 × 200000 次。先算出「前 i 个数的和」，区间 [l, r] 的和就能用两个前缀和相减得到。',
  solve: (r) => {
    const n = r.int()
    const q = r.int()
    const a = r.ints(n)
    const out: string[] = []
    const naive = n * q <= 2000000
    let prefix: number[] = []
    if (!naive) {
      prefix = [0]
      for (let i = 0; i < n; i++) prefix.push(prefix[i] + a[i])
    }
    for (let i = 0; i < q; i++) {
      const l = r.int()
      const rPos = r.int()
      let sum: number
      if (naive) {
        sum = 0
        for (let k = l; k <= rPos; k++) sum += a[k - 1]
      } else {
        sum = prefix[rPos] - prefix[l - 1]
      }
      out.push(String(sum))
    }
    return out
  },
  cases: [
    () => ask([7], [[1, 1]]),
    () => ask([1, 2, 3, 4, 5], [[1, 5], [2, 4], [3, 3], [5, 5]]),
    () => ask([-3, 5, -3, 5], [[1, 4], [1, 2], [2, 4], [2, 3]]),
    () => ask([0, 0, 0], [[1, 3]]),
    (rng) => {
      const n = rng.int(1, 40)
      return ask(rng.ints(n, -50, 50), randomRanges(rng, n, 12))
    },
    (rng) => ask(rng.ints(200000, -1000000000, 1000000000), randomRanges(rng, 200000, 200000)),
    // 全是最大的数：和会超出 32 位
    (rng) => ask(Array.from({ length: 200000 }, () => 1000000000), randomRanges(rng, 200000, 200000))
  ],
  samples: [1, 2],
  solutions: {
    cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int n, q;
    cin >> n >> q;
    // prefix[i] 是前 i 个数的和，prefix[0] = 0
    vector<long long> prefix(n + 1, 0);
    for (int i = 1; i <= n; i++) {
        long long x;
        cin >> x;
        prefix[i] = prefix[i - 1] + x;
    }

    while (q--) {
        int l, r;
        cin >> l >> r;
        cout << prefix[r] - prefix[l - 1] << '\\n';
    }
    return 0;
}
`,
    python: `import sys
from itertools import accumulate


def main() -> None:
    data = sys.stdin.buffer.read().split()
    n, q = int(data[0]), int(data[1])
    a = list(map(int, data[2 : 2 + n]))
    prefix = [0]
    prefix.extend(accumulate(a))

    out = []
    pos = 2 + n
    for _ in range(q):
        l = int(data[pos])
        r = int(data[pos + 1])
        pos += 2
        out.append(str(prefix[r] - prefix[l - 1]))
    sys.stdout.write("\\n".join(out) + "\\n")


if __name__ == "__main__":
    main()
`
  }
})
