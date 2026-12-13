import type { LibraryProblem } from './types'
import L001 from './problems/L001-sequence-sum'
import L002 from './problems/L002-top-score'
import L003 from './problems/L003-leap-year'
import L004 from './problems/L004-prime-count'
import L005 from './problems/L005-palindrome-count'
import L006 from './problems/L006-scoreboard'
import L007 from './problems/L007-first-position'
import L008 from './problems/L008-range-sum'

/**
 * 内置题库。数组顺序就是题号顺序。
 * 新增题目：在 problems/ 下加一个文件，然后在这里登记一行。漏登记会被 library.test.ts 发现。
 */
export const library: readonly LibraryProblem[] = [
  L001,
  L002,
  L003,
  L004,
  L005,
  L006,
  L007,
  L008
]
