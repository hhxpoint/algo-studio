import { sortedDistinct } from '../reader'
import { defineProblem } from '../define'

/** 把数列和询问写成题目约定的输入格式 */
const ask = (n: number, a: number[], xs: number[]): string[] => [
  `${n} ${xs.length}`,
  a.join(' '),
  ...xs.map(String)
]

/** 普及- · 二分：在有序（可重复）的数列里找第一次出现的位置 */
export default defineProblem({
  id: 'L007',
  slug: 'first-position',
  title: '第一次出现在哪里',
  difficulty: '普及-',
  tags: ['二分'],
  timeLimitMs: 1000,
  statement:
    '有一个已经从小到大排好的数列，里面可能有相同的数。\n\n接下来会进行 q 次询问。每次给出一个整数 x，问 x 在数列里第一次出现是第几个数；如果 x 一次都没有出现，回答 -1。',
  inputFormat:
    '第一行两个整数 n 和 q，分别表示数的个数和询问的次数。\n\n第二行 n 个整数 a[1], a[2], …, a[n]，保证从左到右不下降。\n\n接下来 q 行，每行一个整数 x，表示一次询问。\n\n数据范围：1 ≤ n, q ≤ 100000，-1000000000 ≤ a[i], x ≤ 1000000000。',
  outputFormat: '输出 q 行，每行一个整数，按输入顺序回答每次询问。',
  hint: '数列是有序的。要找的不是「有没有」，而是「第一个不小于 x 的位置」，再看那个位置上的数是不是 x。二分的时候想清楚区间怎么收缩，才不会漏掉重复的那一段。',
  solve: (r) => {
    const n = r.int()
    const q = r.int()
    const a = r.ints(n)
    const out: string[] = []
    // 数据小的时候直接逐个找；大了才二分
    const naive = n * q <= 2000000
    for (let i = 0; i < q; i++) {
      const x = r.int()
      let answer = -1
      if (naive) {
        const at = a.indexOf(x)
        if (at !== -1) answer = at + 1
      } else {
        let lo = 0
        let hi = n
        while (lo < hi) {
          const mid = (lo + hi) >> 1
          if (a[mid] < x) lo = mid + 1
          else hi = mid
        }
        if (lo < n && a[lo] === x) answer = lo + 1
      }
      out.push(String(answer))
    }
    return out
  },
  cases: [
    () => ask(1, [5], [5]),
    () => ask(5, [1, 2, 2, 4, 5], [2, 3, 6, 0]),
    () => ask(6, [3, 3, 3, 3, 3, 3], [3, 0, 4]),
    (rng) => ask(12, rng.ints(12, 1, 8).sort((x, y) => x - y), rng.ints(15, 0, 9)),
    () => ask(8, [-5, -3, -3, 0, 0, 0, 2, 7], [-6, -5, -3, -2, 0, 1, 2, 7, 8]),
    // 大量重复：同一个数连成很长的一段，要找的是最左边那个
    (rng) => ask(100000, rng.ints(100000, 1, 50000).sort((x, y) => x - y), rng.ints(100000, -5, 50005)),
    // 几乎不重复，值域铺满整个范围
    (rng) =>
      ask(
        100000,
        sortedDistinct(rng, 100000, 2000000000).map((x) => x - 1000000000),
        rng.ints(100000, -1000000000, 1000000000)
      )
  ],
  samples: [1, 4],
  solutions: {
    cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int n, q;
    cin >> n >> q;
    vector<int> a(n);
    for (int i = 0; i < n; i++) cin >> a[i];

    while (q--) {
        int x;
        cin >> x;
        // lower_bound：第一个不小于 x 的位置
        auto it = lower_bound(a.begin(), a.end(), x);
        if (it != a.end() && *it == x) cout << (it - a.begin()) + 1 << '\\n';
        else cout << -1 << '\\n';
    }
    return 0;
}
`,
    python: `import sys
from bisect import bisect_left


def main() -> None:
    data = sys.stdin.buffer.read().split()
    n, q = int(data[0]), int(data[1])
    a = list(map(int, data[2 : 2 + n]))
    out = []
    for token in data[2 + n : 2 + n + q]:
        x = int(token)
        at = bisect_left(a, x)
        out.append(str(at + 1 if at < n and a[at] == x else -1))
    sys.stdout.write("\\n".join(out) + "\\n")


if __name__ == "__main__":
    main()
`
  }
})
