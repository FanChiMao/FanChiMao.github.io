---
title: 'CyberAudio：从一首歌自动生成分轨和乐谱'
description: 'Intel DevCup 2022 第三名作品。把任意一首歌分离成人声、鼓、贝斯和其他乐器，再转录成 MIDI 和乐谱。这篇介绍音源分离模型 Open-Unmix、音乐转录模型 Basic Pitch，以及怎么用 OpenVINO 让它们在笔记本 CPU 上跑得够快。'
date: '2026-12-14'
topic: 'audio'
lab: 'music'
tags: ['音源分离', '音乐转录', 'OpenVINO', '竞赛解读']
cover: ./images/cover.png
coverAlt: 'CyberAudio 架构图：歌曲波形经过音源分离模型分成人声、鼓、贝斯和其他四轨，再经过音乐转录模型生成 MIDI 和乐谱'
links:
  code: 'https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup'
---

2022 年，我和五位华硕同事组成 CyberAudio 队，参加 Intel 主办的 DevCup，在 60 组队伍中拿到**第 3 名**。作品是一套“数字音频系统”：放进一首歌，它会把各个乐器分开，再把指定的声部转成 MIDI 和乐谱。这篇整理它背后的两个模型，以及把它们搬到 CPU 上运行的过程。 [DevCup 活动页面](https://makerpro.cc/intel-devcup/)

## 想解决的问题

团队里有不少人会弹乐器。听到喜欢的歌时，常常会想自己弹弹看，但会卡在两件事：

- **听不清楚单一乐器。** 流行歌通常有很多乐器和效果器叠在一起，要从中听出贝斯或某个伴奏的旋律并记谱，非常困难。
- **新歌没有谱。** 自学时只能等别人扒谱上传。热门歌曲还好，冷门一点的歌常常找不到。

所以我们想做的是：**给一首歌，自动拆出各个乐器，再把想练的那一轨转成乐谱**。

## 整体流程：两个阶段

![CyberAudio 架构：歌曲波形送进音源分离模型（MSS），分成 Vocal、Drums、Bass、Other 四轨；选定的音轨再送进音乐转录模型（MT）生成 MIDI，最后转成乐谱](./images/pipeline.png)

*两阶段架构。图取自成果报告。*

1. **音源分离**（Music Source Separation，MSS）：把一首歌拆成人声（Vocals）、鼓（Drums）、贝斯（Bass）和其他（Other）四轨。
2. **音乐转录**（Music Transcription，MT）：把分离后的音轨转成 MIDI，也就是每个音符的音高、开始和结束时间。

有了 MIDI，就能生成乐谱图像，搭配分离出来的伴奏一起播放。 [run_convert.py](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/run_convert.py)

## 第一阶段：用 Open-Unmix 分离音源

我们比较了几个音源分离模型，最后选了 **Open-Unmix**（UMX-L）。它在 MUSDB18 排行榜上排第 8，官方提供预训练权重，而且我们成功把它转成 ONNX，能交给 OpenVINO 运行。

Open-Unmix 在**频域**上工作：

1. **转到频域**：用短时傅里叶变换（STFT）把 44.1 kHz 的音频转成频谱，窗口 4096 点、每次移动 1024 点，取幅度得到频谱图 $|X|$。
2. **各自估计**：四个独立的模型（人声、鼓、贝斯、其他各一个）分别从混合的频谱图估计自己那一轨的频谱 $\hat{Y}_j$。
3. **分配能量**：用 Wiener 滤波把混合信号的每个时频点，按照各轨估计的能量比例分出去，概念上是一个软掩码：

$$
\hat{S}_j(t, f) = \frac{\hat{Y}_j(t, f)^2}{\sum_k \hat{Y}_k(t, f)^2}\; X(t, f)
$$

4. **转回时域**：对每一轨做逆变换（iSTFT），得到分离后的音频。

因为四轨的掩码比例加起来是 1，分离出的四轨加总后会还原成原本的混音，不会凭空多出或少掉声音。 [Separator 实现](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_source_separation/umx_openvino/umx_openvino.py#L76)

传统的音源分离也是在频域上套掩码，但掩码是用固定规则设计的，效果有限。深度学习模型是从大量分轨数据中学会“人声的频谱长什么样子”，分得更干净。

## 第二阶段：用 Basic Pitch 转成 MIDI

音乐转录我们试过传统方法和深度学习方法，最后选了 Spotify 的 **Basic Pitch**。它虽然没有在 MusicNet 上和其他方法比较，但实际测试生成的 MIDI 还原度很高，也能转成 ONNX。

Basic Pitch 的输入不是一般的频谱，而是**常数 Q 变换**（Constant-Q Transform，CQT）。CQT 的频率轴是对数刻度：

$$
f_k = f_{\min} \cdot 2^{\,k / b}
$$

其中 $f_{\min}$ 是最低频率（这里是钢琴最低音 27.5 Hz），$b$ 是每个八度的频率格数。这和音乐的结构刚好吻合：每高八度频率加倍，十二平均律的每个半音都占一样多的格子。Basic Pitch 每个半音用 3 格，可以表现细微的音高偏移（例如推弦或滑音）。

CQT 之后，Basic Pitch 再把**谐波**对齐：一个音除了基频，还会在 2 倍、3 倍频率上出现泛音。把频谱按照这些倍数平移后叠在一起，同一个音的基频和泛音就会落在同一个位置，模型用几层小小的卷积就能判断音高。

模型输出三张图，分别是**音符起点**（onset）、**音符持续**和**细致的音高曲线**，最后用阈值转成 MIDI 音符：起点阈值 0.5、持续阈值 0.3、最短音符 58 毫秒。 [转录设置](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_transcription/basic_pitch/openvino_inference.py#L38) · [常量](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_transcription/basic_pitch/constants.py)

传统的转录方法是用基频和泛音的先验知识估计音高，再用隐马尔可夫模型（HMM）和 Viterbi 算法推出最可能的音符序列。它很依赖先验假设，换一种乐器或音色就容易失准，速度也比较慢。

## 用 OpenVINO 在 CPU 上运行

这两个模型原本都是搭配 GPU 推理的。比赛的重点之一是用 Intel 的 **OpenVINO** 把模型部署到一般的电脑上，所以我们把它们转成 ONNX，再交给 OpenVINO 在 CPU 上运行。

转换时最怕的是结果跑掉。我们把 OpenVINO 版的分离结果和原本 PyTorch 版逐点比较，误差在 $10^{-6}$ 以内，可以视为相同。 [精度比对](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_source_separation/umx_openvino/umx_openvino.py#L214)

在一台笔记本（Intel Core i7-11370H）上的速度：

**处理一首约 4 分钟的歌**

| 阶段 | 模型 | 时间 | benchmark_app 吞吐量 |
| --- | --- | --- | --- |
| 音源分离 | Open-Unmix | 约 1.5 分钟 | 29.46 FPS |
| 音乐转录 | Basic Pitch | 不到 1 分钟 | 17.22 FPS |

不需要 GPU，一般的笔记本就能在几分钟内处理完一首歌。

## 成品：一个网页界面

我们把两个阶段包成一个网页界面：

- **Home**：首页，按“START NOW”开始。
- **Transpose**：选择 mp3 文件和要转谱的声部（人声、贝斯、鼓；其他一定会转），按下 Transform 开始处理。
- **Your Library**：列出处理好的歌曲，点进去可以看乐谱、切换不同声部，并播放 MIDI 搭配伴奏。

![CyberAudio 的首页：背景是钢琴键盘，中间写着 ALL SHEETS CAN BE SHOWN TO YOU WITH JUST ONE SONG，下方有 START NOW 按钮](./images/home.jpg)

*首页。*

![CyberAudio 的乐谱页：画面中央显示转录出来的钢琴乐谱，下方是播放控制栏](./images/score.jpg)

*乐谱页：显示转录出的乐谱，下方可以播放。*

## 心得

**选模型时，能不能部署和准确度一样重要。** 我们看过 D3Net、Wave-U-Net 等分离模型，最后选的 Open-Unmix 在排行榜上不是第一，但它有现成的预训练权重、能转成 ONNX、在 CPU 上也够快。比赛的目标是一个能实际用的系统，这几点比多零点几分更重要。

**分离和转录是互相搭配的。** 直接对混音转录，不同乐器的音符容易混在一起；先分离再转录，转录模型面对的就是单一声部。分离出的音轨也能直接当作练习用的伴奏。

MIDI 也打开了更多应用：转调、节奏游戏、风格转换，都可以建立在这套分轨加转谱的流程上。
