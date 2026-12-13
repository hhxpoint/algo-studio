import { defineProblem, fixed } from '../define'

/** 入门 · 分支：闰年规则里最容易错的是「整百」那一条 */
export default defineProblem({
  id: 'L003',
  slug: 'leap-year',
  title: '闰年判断',
  difficulty: '入门',
  tags: ['分支'],
  timeLimitMs: 1000,
  statement:
    '公历的一年有 365 天；闰年多一天，二月有 29 天。判断规则是：\n\n- 年份能被 4 整除、但不能被 100 整除，是闰年；\n- 年份能被 400 整除，也是闰年。\n\n其余都不是闰年。给一个年份，判断它是不是闰年。',
  inputFormat: '一行，一个整数 y，表示年份。\n\n数据范围：1583 ≤ y ≤ 9999（公历从 1582 年才开始使用）。',
  outputFormat: '是闰年输出 Yes，不是输出 No。',
  hint: '两条规则是「或者」的关系。能被 100 整除的年份里，只有能被 400 整除的才是闰年。',
  solve: (r) => {
    const y = r.int()
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
    return [leap ? 'Yes' : 'No']
  },
  // 随机的几组各取互不重叠的范围：一道题里不该有两组一样的数据
  cases: [
    ...fixed(['2024'], ['1900'], ['2000'], ['2023'], ['1600'], ['2100'], ['1583'], ['9996'], ['2400']),
    // 整百年份：只有被 400 整除的才是闰年
    (rng) => [String(rng.pick([1700, 1800]))],
    (rng) => {
      // 2200 到 9900 之间不被 400 整除的整百年
      let k = rng.int(22, 99)
      while (k % 4 === 0) k = rng.int(22, 99)
      return [String(k * 100)]
    },
    // 被 400 整除的整百年：闰年
    (rng) => [String(rng.int(7, 24) * 400)],
    (rng) => [String(rng.int(1584, 1599))],
    (rng) => [String(rng.int(1601, 1699))],
    (rng) => [String(rng.int(1901, 1999))],
    // 末两位不是 00：不会和上面任何一个整百年撞上
    (rng) => [String(rng.int(25, 98) * 100 + rng.int(1, 99))]
  ],
  samples: [0, 1],
  solutions: {
    cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int y;
    cin >> y;
    bool leap = (y % 4 == 0 && y % 100 != 0) || (y % 400 == 0);
    cout << (leap ? "Yes" : "No") << '\\n';
    return 0;
}
`,
    python: `import sys


def main() -> None:
    y = int(sys.stdin.buffer.read())
    leap = (y % 4 == 0 and y % 100 != 0) or y % 400 == 0
    print("Yes" if leap else "No")


if __name__ == "__main__":
    main()
`
  }
})
