import { defineProblem, fixed } from '../define'

/** 入门 · 模拟：读入一列数，求和。注意和会超出 32 位整数 */
export default defineProblem({
  id: 'L001',
  slug: 'sequence-sum',
  title: '数列求和',
  difficulty: '入门',
  tags: ['模拟'],
  timeLimitMs: 1000,
  statement: '给出一列整数，求它们全部加起来是多少。\n\n和可能超出 32 位整数的表示范围，读入与累加时都要留意。',
  inputFormat:
    '第一行一个整数 n，表示数的个数。\n\n第二行 n 个整数 a[1], a[2], …, a[n]，相邻两个之间用一个空格隔开。\n\n数据范围：1 ≤ n ≤ 100000，-1000000000 ≤ a[i] ≤ 1000000000。',
  outputFormat: '输出一行，一个整数，表示这 n 个数的和。',
  hint: '用 64 位整数（C++ 的 long long）累加。Python 的整数没有范围限制，不用特别处理。',
  solve: (r) => {
    const n = r.int()
    const a = r.ints(n)
    return [String(a.reduce((sum, x) => sum + x, 0))]
  },
  cases: [
    ...fixed(['1', '5'], ['4', '1 2 3 4'], ['3', '-1 -2 -3'], ['5', '0 0 0 0 0'], [
      '6',
      '1000000000 1000000000 -1000000000 -1000000000 1000000000 0'
    ]),
    (rng) => {
      const n = rng.int(1, 20)
      return [String(n), rng.ints(n, -1000, 1000).join(' ')]
    },
    (rng) => ['100000', rng.ints(100000, -1000000000, 1000000000).join(' ')],
    // 全是很大的正数：和会超出 32 位
    (rng) => ['99999', rng.ints(99999, 999999999, 1000000000).join(' ')]
  ],
  samples: [0, 2],
  solutions: {
    cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int n;
    cin >> n;
    long long total = 0;
    for (int i = 0; i < n; i++) {
        long long x;
        cin >> x;
        total += x;
    }
    cout << total << '\\n';
    return 0;
}
`,
    python: `import sys


def main() -> None:
    data = sys.stdin.buffer.read().split()
    n = int(data[0])
    print(sum(map(int, data[1 : 1 + n])))


if __name__ == "__main__":
    main()
`
  }
})
