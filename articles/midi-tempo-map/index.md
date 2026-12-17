---
title: MIDI 里的 480 个 tick 有多长？
date: 2026-12-17
domain: 音视频
tags: [MIDI, 速度映射, 时间换算]
---

同一个 MIDI 音符，按下时的速度算，键应按住 500 毫秒；按松开时的速度算，又该按住 750 毫秒。在这份[可以下载的 MIDI 文件](./tempo-change.mid)里，两个答案都对不上事件时间。按键期间只变了一次速，实际从按下到松开相隔 **625 毫秒**。

文件里有两把尺。第一把给音符定位，用 tick 表示走到了乐谱的哪里；第二把把这段距离换成钟表时间。这个例子把一个四分音符划成 480 tick，整首曲子都沿用这个刻度。变速改变的是走完这些 tick 要多久。

## 先把两条轨道对到同一把尺上

附件是一份格式 1 的标准 MIDI 文件（SMF）。第一条轨道在开头设定速度，又在第 720 tick 改速；第二条轨道只记录一个音的按下与松开。每条轨道内，事件前的 `delta time` 记录距**本轨上一个事件**经过的 tick 数。两轨从同一个零点出发，但各自累计。比如音符轨两次都写 480，按下就位于第 480 tick，松开位于第 960 tick。[标准 MIDI 文件规范](https://midi.org/standard-midi-files-specification)

把两轨的绝对位置算出来，才可以把事件排到一张时间表里。下表略去了轨道结束标记。观察变速那一行：文件在速度轨写的是 720，合并后距上一事件却只有 240。

| 事件 | 所在轨道 | 本轨的 delta（tick） | 绝对位置（tick） | 距表中上一事件（tick） |
| --- | --- | ---: | ---: | ---: |
| 设为 500 000 微秒／四分音符 | 速度轨 | 0 | 0 | 0 |
| 按下 60 号音 | 音符轨 | 480 | 480 | 480 |
| 改为 750 000 微秒／四分音符 | 速度轨 | 720 | 720 | 240 |
| 松开 60 号音 | 音符轨 | 480 | 960 | 240 |

如果直接把两条轨道的 delta 拼在一起累加，第二条轨道的起点就被移到了第一条轨道的末尾。只读音符轨则会漏掉中途的变速。导出字幕、钢琴卷帘或播放时间表时，应先让各轨事件共享同一条 tick 时间轴。

## 走到变速点，再换速度

SMF 的 `Set Tempo` 事件给出的是**一个四分音符占用多少微秒**。若一段间隔内速度为 $u$ 微秒／四分音符，文件分辨率为 $P$ tick／四分音符，那么这段的微秒数就是 $\Delta t_{\mathrm{tick}}\times u/P$。对附件里的 $P=480$，从起点到按键走了 480 tick，按键时刻因此为 500 毫秒。文件开头若没有指定速度，默认值也是 500 000 微秒／四分音符。[Mido 对速度与分辨率的说明](https://mido.readthedocs.io/en/stable/files/midi.html#tempo-and-beat-resolution)

从按键到松键的 480 tick 恰好横跨变速点，要分两段算：

- 第 480 到第 720 tick，走了半个四分音符。按原速度，这段占 $240\times500\,000/480=250\,000$ 微秒。
- 第 720 到第 960 tick，又走了半个四分音符。按新速度，这段占 $240\times750\,000/480=375\,000$ 微秒。

所以变速事件发生在第 750 毫秒，松键发生在第 1 125 毫秒。按下与松开之间相隔 $250+375=625$ 毫秒。这里直接取两种整拍时长的算术平均也恰好得到 625，只因为变速点平分了音符。例如把变速点从第 720 tick 移到第 600 tick，同一个音就会在原速度下走 120 tick、在新速度下走 360 tick，总时长变为 $125+562.5=687.5$ 毫秒。

## 从实际文件读出事件时间

下面的程序在 Linux、Python 3.12.16 和 Mido 1.3.3 下运行。将附件与代码放在同一目录，保存代码为 `timeline.py`，执行 `python -m pip install mido==1.3.3`，再运行 `python timeline.py`。只读取文件，不需要 MIDI 设备。

`merge_tracks` 将同步轨道按播放顺序合并，并将每个间隔改写为相对合并后上一事件的 tick 数。循环先用当前速度走完这个间隔，再处理刚到达的事件；若此时遇到变速，新速度从下一段起生效。由于各段分母都是同一个分辨率，可以先累加整数乘积，到显示时再做除法。[Mido 的轨道合并接口](https://mido.readthedocs.io/en/stable/api.html#mido.merge_tracks)

```python
from mido import MidiFile, merge_tracks

song = MidiFile("tempo-change.mid")
ppqn = song.ticks_per_beat
if song.type == 2 or ppqn <= 0:
    raise ValueError("示例需要同步轨道和按四分音符计时的文件")

tempo = 500_000
tick = 0
time_numerator = 0

for event in merge_tracks(song.tracks):
    tick += event.time
    time_numerator += event.time * tempo
    if event.type == "set_tempo":
        tempo = event.tempo
    if event.type in {"set_tempo", "note_on", "note_off"}:
        milliseconds = time_numerator / (ppqn * 1_000)
        print(f"{tick:4d}  {milliseconds:8.3f} ms  {event.type}")
```

第三行是检查更新顺序最方便的位置。它应显示 `720   750.000 ms  set_tempo`。如果先装入新速度，再给刚过去的 240 tick 计时，变速事件本身就会被错误地推迟到 875 毫秒。最后一行应落在 `1125.000 ms`；减去 `note_on` 所在的 `500.000 ms`，得到的就是按键时长。音源在松键后还可能有延音或释放尾音，实际声音何时消失是另一个问题。

这套换算针对文件头用**每四分音符的 tick 数**定义分辨率的文件。如果文件头选择 SMPTE 计时，一 tick 的时长由帧率与每帧 tick 数决定，不能代入这里的四分音符公式。先认清文件头给的是哪把尺，变速事件的位置和它影响的那一段时间才各有着落。
