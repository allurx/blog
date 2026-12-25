---
title: 从 31 日开始，每月一次的日历事件会在哪天出现？
date: 2026-12-25
domain: 软件设计
tags: [iCalendar, RRULE, 日期时间, 周期规则]
---

假设第一份月报定在 2026 年 12 月 31 日上午 9 点发送。如果在 iCalendar 里只写“每月一次”，接下来三份会落在 2027 年的 1 月 31 日、3 月 31 日和 5 月 31 日。二月和四月都没有月报。要让每个月都生成一份，得先说清楚：要的是每月 **31 日**，还是每月**最后一天**？

## 为什么二月没有消耗一次名额

下面是事件里的两行属性。示例用同一地点的本地时间，只比较日期，不做时区换算。

```text
DTSTART:20261231T090000
RRULE:FREQ=MONTHLY;COUNT=4
```

`FREQ=MONTHLY` 让规则逐月寻找日期。这里没有给出日号，便从起点 `DTSTART` 取得 31；时刻也沿用上午 9 点。2027 年 2 月没有 31 日，所以这个月没有有效实例。它既不消耗一次 `COUNT`，也不会把下个月的日号改成 28。到了三月，规则仍然寻找 31 日。起点已经算第一次，第四次才会落到五月。[RFC 5545 对递推规则和无效日期的定义](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.3.10)

## 月底从哪一组日期里选

同一个起点也能满足另外两种意图。2026 年 12 月 31 日是星期四，既是日历月末，也是当月最后一个周一至周五之间的日期。到了次月，这三种规则才显出差别。表中各行均以 `FREQ=MONTHLY` 为基础，每天只考虑上午 9 点这一个时刻。

| 想要的日期 | 加入 RRULE 的条件 | 2027 年 1 月 | 2027 年 2 月 |
| --- | --- | --- | --- |
| 固定 31 日 | `BYMONTHDAY=31` | 31 日 | 无 |
| 日历月末 | `BYMONTHDAY=-1` | 31 日 | 28 日 |
| 当月最后一个周一至周五 | `BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1` | 29 日 | 26 日 |

两个 `-1` 数的对象不同。`BYMONTHDAY=-1` 从这个月的日历末尾倒数一天，平年二月得到 28 日，闰年二月自然得到 29 日。`BYSETPOS=-1` 则在当月**已经筛好的候选集合**里取最后一项。2027 年 1 月 31 日是星期日，30 日是星期六，这两天都没通过 `BYDAY` 的筛选，所以最后剩下的是星期五 29 日。

把 `BYMONTHDAY=-1` 和 `BYDAY=MO,TU,WE,TH,FR` 直接写在一起，又会得到第四种行为：只接受恰好落在周一至周五的日历月末。2027 年 1 月没有日期能同时满足这两个条件，规则也不会向前寻找星期五。这是检查“最后一个工作日”实现时很有用的反例。若业务还要考虑法定节假日或周末调休，就需要用相应地区的工作日历确定候选日期。

## 用四次实际输出核对规则

下面用 `python-dateutil` 解析规则。三个起点相同，`COUNT` 也相同，只有选择日期的条件不同。示例在 Linux、Python 3.12.16 和 python-dateutil 4.0.0 上运行。在虚拟环境中执行 `python -m pip install python-dateutil==4.0.0`，将代码保存为 `month_end.py` 后执行 `python month_end.py`。[dateutil 的递推规则文档](https://dateutil.readthedocs.io/en/stable/rrule.html)

```python
from datetime import datetime
from dateutil.rrule import rrulestr

start = datetime(2026, 12, 31, 9)
rules = {
    "每月31日": "BYMONTHDAY=31",
    "每月末日": "BYMONTHDAY=-1",
    "最后一个周一至周五": "BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
}

for label, selector in rules.items():
    rule = f"FREQ=MONTHLY;{selector};COUNT=4"
    dates = rrulestr(rule, dtstart=start)
    print(label, *(d.date().isoformat() for d in dates))
```

```text
每月31日 2026-12-31 2027-01-31 2027-03-31 2027-05-31
每月末日 2026-12-31 2027-01-31 2027-02-28 2027-03-31
最后一个周一至周五 2026-12-31 2027-01-29 2027-02-26 2027-03-31
```

如果产品界面提供“每月末日”选项，保存时就应保留 `BYMONTHDAY=-1` 这条意图。仅保存第一次发生的日期，以后无法从一个 31 日反推出用户当时选了什么。导出事件时，还应把 `DTSTART` 设为符合所选规则的首个时刻：RFC 5545 对起点与规则不匹配时生成的递推集合没有给出确定结果。[RFC 5545 的 RRULE 属性说明](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.8.5.3)
