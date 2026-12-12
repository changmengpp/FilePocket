"""
算法竞赛训练：动态规划专题
题目：0/1 背包、最长递增子序列、编辑距离
"""

from __future__ import annotations

from functools import lru_cache


def knapsack(weights: list[int], values: list[int], capacity: int) -> int:
    """0/1 背包：返回容量内可获得的最大价值。

    状态 dp[j] 表示容量 j 下的最大价值；倒序遍历避免同一物品被重复选取。
    时间复杂度 O(n * capacity)，空间复杂度 O(capacity)。
    """
    dp = [0] * (capacity + 1)
    for weight, value in zip(weights, values):
        for j in range(capacity, weight - 1, -1):
            dp[j] = max(dp[j], dp[j - weight] + value)
    return dp[capacity]


def longest_increasing_subsequence(nums: list[int]) -> int:
    """O(n log n) 的 LIS，tails[i] 表示长度为 i+1 的上升子序列的最小结尾。"""
    import bisect

    tails: list[int] = []
    for num in nums:
        index = bisect.bisect_left(tails, num)
        if index == len(tails):
            tails.append(num)
        else:
            tails[index] = num
    return len(tails)


@lru_cache(maxsize=None)
def edit_distance(a: str, b: str) -> int:
    """编辑距离：插入、删除、替换的代价均为 1。"""
    if not a:
        return len(b)
    if not b:
        return len(a)
    if a[0] == b[0]:
        return edit_distance(a[1:], b[1:])
    return 1 + min(
        edit_distance(a[1:], b),
        edit_distance(a, b[1:]),
        edit_distance(a[1:], b[1:]),
    )


def main() -> None:
    assert knapsack([1, 3, 4, 5], [1, 4, 5, 7], 7) == 9
    assert longest_increasing_subsequence([10, 9, 2, 5, 3, 7, 101, 18]) == 4
    assert edit_distance("kitten", "sitting") == 3
    print("all dynamic programming checks passed")


if __name__ == "__main__":
    main()
