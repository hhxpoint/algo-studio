import { defineProblem, fixed } from '../define'

/** 普及- · 排序：相等的时候保持原来的顺序（稳定排序） */
export default defineProblem({
  id: 'L006',
  slug: 'scoreboard',
  title: '成绩榜',
  difficulty: '普及-',
  tags: ['排序'],
  timeLimitMs: 1000,
  statement:
    'n 名同学参加了一次测验，学号是 1 到 n。现在要按分数从高到低排一张榜。\n\n分数相同的同学，学号小的排在前面。请输出榜上从上到下每个人的学号。',
  inputFormat:
    '第一行一个整数 n。\n\n第二行 n 个整数 s[1], s[2], …, s[n]，第 i 个是学号为 i 的同学的分数。\n\n数据范围：1 ≤ n ≤ 100000，0 ≤ s[i] ≤ 100。',
  outputFormat: '输出 n 行，每行一个整数，按榜单从上到下的顺序给出学号。',
  hint: '可以按「分数降序、学号升序」两个关键字排序；也可以利用稳定排序：学号本来是升序给的，只按分数降序排，并列的自然保持学号小的在前。',
  solve: (r) => {
    const n = r.int()
    const scores = r.ints(n)
    const order = Array.from({ length: n }, (_, i) => i)
    // 数据小的时候用朴素的选择排序：每轮从剩下的里面挑最好的
    if (n <= 200) {
      const rest = [...order]
      const result: number[] = []
      while (rest.length > 0) {
        let pick = 0
        for (let k = 1; k < rest.length; k++) {
          if (scores[rest[k]] > scores[rest[pick]]) pick = k
        }
        result.push(...rest.splice(pick, 1))
      }
      return result.map((i) => String(i + 1))
    }
    order.sort((a, b) => scores[b] - scores[a] || a - b)
    return order.map((i) => String(i + 1))
  },
  cases: [
    ...fixed(['1', '88'], ['3', '90 85 90'], ['5', '70 70 70 70 70'], ['6', '60 100 60 80 100 60']),
    (rng) => {
      const n = rng.int(1, 60)
      return [String(n), rng.ints(n, 0, 100).join(' ')]
    },
    (rng) => ['100000', rng.ints(100000, 0, 100).join(' ')],
    // 只有 0 到 3 四种分数：大量并列
    (rng) => ['100000', rng.ints(100000, 0, 3).join(' ')]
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
    vector<int> score(n);
    for (int i = 0; i < n; i++) cin >> score[i];

    vector<int> order(n);
    for (int i = 0; i < n; i++) order[i] = i + 1;
    // 稳定排序：分数相同的保持原有顺序，也就是学号小的在前
    stable_sort(order.begin(), order.end(), [&](int a, int b) { return score[a - 1] > score[b - 1]; });

    for (int i = 0; i < n; i++) cout << order[i] << '\\n';
    return 0;
}
`,
    python: `import sys


def main() -> None:
    data = sys.stdin.buffer.read().split()
    n = int(data[0])
    score = list(map(int, data[1 : 1 + n]))
    order = sorted(range(1, n + 1), key=lambda i: (-score[i - 1], i))
    sys.stdout.write("\\n".join(map(str, order)) + "\\n")


if __name__ == "__main__":
    main()
`
  }
})
