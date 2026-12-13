import { defineProblem, fixed } from '../define'

/** 入门 · 枚举：一边读一边维护最大值 */
export default defineProblem({
  id: 'L002',
  slug: 'top-score',
  title: '最高分是谁',
  difficulty: '入门',
  tags: ['枚举'],
  timeLimitMs: 1000,
  statement:
    '一次测验有 n 名同学参加，学号是 1 到 n。现在给出每个人的分数，想知道最高分是多少、是谁考出来的。\n\n如果最高分有好几个人并列，取学号最小的那一个。',
  inputFormat:
    '第一行一个整数 n，表示人数。\n\n第二行 n 个整数 s[1], s[2], …, s[n]，第 i 个是学号为 i 的同学的分数。\n\n数据范围：1 ≤ n ≤ 100000，0 ≤ s[i] ≤ 100。',
  outputFormat: '输出一行，两个整数，用一个空格隔开：最高分，以及取得最高分的同学的学号。',
  hint: '不需要排序。按顺序看一遍，记录「到目前为止的最高分」和「它第一次出现的位置」。',
  solve: (r) => {
    const n = r.int()
    const scores = r.ints(n)
    let best = -1
    let who = 0
    for (let i = 0; i < n; i++) {
      if (scores[i] > best) {
        best = scores[i]
        who = i + 1
      }
    }
    return [`${best} ${who}`]
  },
  cases: [
    ...fixed(['1', '60'], ['3', '90 85 90'], ['5', '70 70 70 70 70'], ['4', '0 0 0 100']),
    (rng) => {
      const n = rng.int(1, 30)
      return [String(n), rng.ints(n, 0, 100).join(' ')]
    },
    // 几乎所有人并列：最高分第一次出现的位置才是关键
    (rng) => ['100000', rng.ints(100000, 95, 100).join(' ')],
    (rng) => ['100000', rng.ints(100000, 0, 100).join(' ')]
  ],
  samples: [1, 3],
  solutions: {
    cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int n;
    cin >> n;
    int best = -1;
    int who = 1;
    for (int i = 1; i <= n; i++) {
        int score;
        cin >> score;
        // 严格大于才更新：并列时保留最先出现的那个
        if (score > best) {
            best = score;
            who = i;
        }
    }
    cout << best << ' ' << who << '\\n';
    return 0;
}
`,
    python: `import sys


def main() -> None:
    data = sys.stdin.buffer.read().split()
    n = int(data[0])
    best = -1
    who = 1
    for i in range(1, n + 1):
        score = int(data[i])
        if score > best:
            best = score
            who = i
    print(best, who)


if __name__ == "__main__":
    main()
`
  }
})
