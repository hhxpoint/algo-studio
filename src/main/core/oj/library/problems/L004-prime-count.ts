import { defineProblem, fixed } from '../define'

/** 入门 · 筛法：不大于 n 的质数有多少个 */
export default defineProblem({
  id: 'L004',
  slug: 'prime-count',
  title: '有多少个质数',
  difficulty: '入门',
  tags: ['数学', '筛法'],
  timeLimitMs: 2000,
  statement:
    '一个大于 1 的整数，如果除了 1 和它自己没有别的因数，就叫质数。\n\n给一个整数 n，问 1 到 n 之间（包含 n）一共有多少个质数。',
  inputFormat: '一行，一个整数 n。\n\n数据范围：1 ≤ n ≤ 1000000。',
  outputFormat: '输出一行，一个整数，表示质数的个数。',
  hint: '逐个试除会太慢。从 2 开始，每遇到一个还没被划掉的数，它就是质数；把它的所有倍数划掉。',
  solve: (r) => {
    const n = r.int()
    const composite = new Uint8Array(n + 1)
    let count = 0
    for (let i = 2; i <= n; i++) {
      if (composite[i]) continue
      count += 1
      for (let j = i * i; j <= n; j += i) composite[j] = 1
    }
    return [String(count)]
  },
  cases: [
    ...fixed(['1'], ['2'], ['3'], ['4'], ['10'], ['100'], ['1000'], ['7919'], ['7920'], ['999983'], ['1000000']),
    (rng) => [String(rng.int(1, 1000000))],
    (rng) => [String(rng.int(1, 1000000))],
    (rng) => [String(rng.int(1, 1000000))],
    (rng) => [String(rng.int(1, 1000000))]
  ],
  samples: [4, 5],
  solutions: {
    cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int n;
    cin >> n;
    vector<bool> composite(n + 1, false);
    int count = 0;
    for (int i = 2; i <= n; i++) {
        if (composite[i]) continue;
        count++;
        // 从 i*i 开始划就够了：更小的倍数已经被更小的质数划过
        for (long long j = 1LL * i * i; j <= n; j += i) composite[j] = true;
    }
    cout << count << '\\n';
    return 0;
}
`,
    python: `import sys


def main() -> None:
    n = int(sys.stdin.buffer.read())
    composite = bytearray(n + 1)
    count = 0
    for i in range(2, n + 1):
        if composite[i]:
            continue
        count += 1
        start = i * i
        # 一次把 i 的所有倍数标成合数，比逐个赋值快得多。
        # 写进去的必须是 1（合数）：写全零等于没标记。i*i 已经超过 n 时一个倍数都没有，
        # 必须跳过：硬算长度会得到负数
        if start <= n:
            composite[start::i] = b"\\x01" * ((n - start) // i + 1)
    print(count)


if __name__ == "__main__":
    main()
`
  }
})
