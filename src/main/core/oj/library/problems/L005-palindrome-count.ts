import { defineProblem, fixed } from '../define'
import type { Rng } from '../rng'

/** 造一个回文数：取一半，再镜像 */
const palindrome = (rng: Rng): number => {
  const half = String(rng.int(1, 9999))
  const doubled = rng.chance(0.5)
  return Number(half + [...half].reverse().join('').slice(doubled ? 0 : 1))
}

/** 入门 · 字符串：把整数的写法当成字符串来看 */
export default defineProblem({
  id: 'L005',
  slug: 'palindrome-count',
  title: '回文数有多少个',
  difficulty: '入门',
  tags: ['字符串', '枚举'],
  timeLimitMs: 1000,
  statement:
    '把一个整数的十进制写法倒过来读，如果和原来一模一样，就叫它回文数。例如 121、9889、7 都是回文数；120 不是，因为它倒过来是 021。\n\n给出 n 个非负整数，问其中有多少个回文数。',
  inputFormat:
    '第一行一个整数 n。\n\n第二行 n 个整数 a[1], a[2], …, a[n]，相邻两个之间用一个空格隔开。整数的写法里没有多余的前导零。\n\n数据范围：1 ≤ n ≤ 100000，0 ≤ a[i] ≤ 1000000000。',
  outputFormat: '输出一行，一个整数，表示回文数的个数。',
  hint: '不需要真的把数字倒过来算。把每个数看成字符串，比较它和它的反转是否相同。',
  solve: (r) => {
    const n = r.int()
    const a = r.ints(n)
    let count = 0
    for (const x of a) {
      const s = String(x)
      if (s === [...s].reverse().join('')) count += 1
    }
    return [String(count)]
  },
  cases: [
    ...fixed(['1', '121'], ['3', '120 10 0'], ['4', '9889 7 999999999 100'], ['3', '10 100 12'], [
      '6',
      '11 22 33 44 55 66'
    ]),
    (rng) => {
      const n = rng.int(1, 40)
      return [String(n), rng.ints(n, 0, 1000000000).join(' ')]
    },
    (rng) => ['100000', rng.ints(100000, 0, 1000000000).join(' ')],
    // 一半左右是回文数：答案不会小到看不出错
    (rng) => ['50000', Array.from({ length: 50000 }, () => palindrome(rng)).join(' ')]
  ],
  samples: [1, 2],
  solutions: {
    cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int n;
    cin >> n;
    int count = 0;
    for (int i = 0; i < n; i++) {
        string s;
        cin >> s;
        string reversed(s.rbegin(), s.rend());
        if (s == reversed) count++;
    }
    cout << count << '\\n';
    return 0;
}
`,
    python: `import sys


def main() -> None:
    data = sys.stdin.buffer.read().split()
    n = int(data[0])
    count = 0
    for token in data[1 : 1 + n]:
        if token == token[::-1]:
            count += 1
    print(count)


if __name__ == "__main__":
    main()
`
  }
})
