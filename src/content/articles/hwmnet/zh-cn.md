---
title: 'HWMNet 论文解读：用半小波注意力恢复暗部细节'
description: 'HWMNet 是一个在 ICIP 2022 发表的低光图像增强模型。这篇介绍 M-Net+ 的多尺度设计、为什么只对一半通道做小波变换，以及在 LOL 和 MIT-Adobe FiveK 上的实验结果。'
date: '2026-12-14'
coAuthor: 'gpt'
topic: 'low-light'
tags: ['低光图像增强', '小波变换', 'M-Net', '论文解读']
cover: ./images/cover.png
coverAlt: 'HWMNet 的四层 M-Net+ 架构图，各尺度使用半小波注意力块，最后以 SKFF 融合重建'
lab: 'brighten/hwmnet-lol'
links:
  paper: 'https://ieeexplore.ieee.org/document/9897503'
  arxiv: 'https://arxiv.org/abs/2203.01296'
  code: 'https://github.com/FanChiMao/HWMNet'
  video: 'https://youtu.be/docLJbxJkyA'
  slides: 'https://docs.google.com/presentation/d/1S9NA2iRXbMGQEcEupBIzcomO-fi4y0i7/edit'
---

HWMNet（Half Wavelet Attention M-Net）是我和 Tsung-Jung Liu、Kuan-Hsien Liu 两位老师一起发表在 **ICIP 2022** 的低光图像增强模型。它和 SRMNet 一样采用多尺度架构，处理的是另一个图像修复问题。当一张照片太暗时，模型要怎么同时恢复亮度和细节？ [HWMNet 预印本](https://arxiv.org/abs/2203.01296)

## 低光图像增强要解决什么

调高照片亮度，原本躲在阴影里的纹理会变清楚，图像传感器的噪声也会一起变明显。如果对整张照片应用同一个增益，原本就亮的区域还可能过曝。理想的增强需要同时看整体明暗和局部细节。

在平坦区域，剧烈的局部变化往往值得抑制。在轮廓或纹理附近，类似的变化可能正是需要留下的信号。HWMNet 把部分特征转进小波域，以便直接处理不同方向的局部变化。

## 从 M-Net 到 M-Net+

![HWMNet 整体架构，左侧以双线性缩放提供四个尺度的输入，右侧用 SKFF 融合特征](./images/architecture.png)

*HWMNet 的四尺度架构。左侧是原始图像的多尺度输入，橘色箭头是半小波注意力块，右侧是多尺度融合。图引自论文 Fig. 1。*

M-Net 在 U-Net 两侧加了额外的多尺度路径。**M-Net+** 沿用这个思路，将不同分辨率的特征引入编码器，再在重建前融合。

1. **编码器主干**用 Pixel Unshuffle 下采样，把每个 2×2 块的值搬到通道维度，再用 1×1 卷积调整通道数。
2. **左侧路径**用双线性插值把原图逐次缩小，各尺度共用一个 3×3 卷积来提取 96 通道的浅层特征，再与主干特征拼接。深层因此能直接看到缩小版的原图。
3. **解码器**用 Pixel Shuffle 放大主干特征，接回编码器的同尺度特征。四个尺度的输出最后对齐到原始分辨率，由 SKFF 逐通道做加权融合，再以 3×3 卷积预测要加回原图的 RGB 残差。 [论文 §3.1-3.2](https://arxiv.org/pdf/2203.01296#page=2) · [模型实现](https://github.com/FanChiMao/HWMNet/blob/main/model/HWMNet.py)

这里的 SKFF 和 SRMNet 用的是同一个思路。以某个通道为例，SKFF 会根据当前图像的特征估计四个尺度的权重，经 softmax 后加起来等于 1。融合后每个通道输出一张特征图。

## Half Wavelet Attention Block

### 一次 Haar 小波变换做了什么

Haar 离散小波变换（DWT）对每个 2×2 块做四组加减。假设左上、右上、左下、右下依次是 `a, b, c, d`，公开实现的顺序如下。 [小波变换实现](https://github.com/FanChiMao/HWMNet/blob/main/WT/transform.py)

$$
\begin{aligned}
\mathrm{LL} &= \tfrac{1}{2}(\phantom{-}a + b + c + d) && \text{低频近似} \\
\mathrm{HL} &= \tfrac{1}{2}(-a + b - c + d) && \text{左右差异} \\
\mathrm{LH} &= \tfrac{1}{2}(-a - b + c + d) && \text{上下差异} \\
\mathrm{HH} &= \tfrac{1}{2}(\phantom{-}a - b - c + d) && \text{对角变化}
\end{aligned}
$$

2×2 块里如果四个值都一样，三组高频系数都是零，信息集中在 LL。如果右边比左边亮，HL 就有响应。四个子频带合在一起保留原来的四个值所含的信息，可以用逆小波变换（IWT）还原。这也给模型一个把低频亮度和局部变化分开处理的方式。

### 为什么只转换一半通道

![HWAB 将通道分成直通和小波两路，小波路径经过 DWT、双注意力与 IWT 后再合并](./images/hwab.png)

*半小波注意力块。小波域中的通道注意力和空间注意力平行计算，转回空间域后才与直通路径融合。图引自论文 Fig. 2。*

输入形状是 `B × C × H × W`。模块沿通道将特征分成两半，一路保留原本的空间域特征，另一路做 DWT。每个通道产生四个子频带，所以小波路径的形状变成 `B × 2C × H/2 × W/2`。这样可以让部分通道保留原来的表征，同时把小波域的运算集中在另一部分。

小波路径先做卷积，再分别做**空间注意力**与**通道注意力**。两路结果拼接、用 1×1 卷积融合并加回原始小波系数。IWT 把它转回 `B × C/2 × H × W`，接着与直通的另一半拼接，再加上整个块的残差。以下是保留数据流的 PyTorch 摘要。 [论文 §3.3](https://arxiv.org/pdf/2203.01296#page=3) · [HWB 实现](https://github.com/FanChiMao/HWMNet/blob/main/model/HWMNet.py#L138)

```python
def forward(self, x):
    wavelet_input, identity = x.chunk(2, dim=1)
    coefficients = self.dwt(wavelet_input)
    features = self.body(coefficients)
    attention = torch.cat([self.WSA(features), self.WCA(features)], dim=1)
    spatial = self.iwt(self.conv1x1(attention) + coefficients)

    merged = torch.cat([spatial, identity], dim=1)
    return self.activate(self.conv3x3(merged)) + self.conv1x1_final(x)
```

小波高频也会对噪声产生响应。DWT 提供一组更容易描述局部变化的特征，最后该保留哪些变化，仍然要靠网络从训练数据学出来。

## 训练方式

- **LOL** 有 485 对低光／正常曝光的训练图像和 15 对测试图像，原始尺寸是 600×400。每张训练图像随机裁剪 10 个 256×256 的 patch。
- **MIT-Adobe FiveK** 以摄影专家 C 的后期调整结果作为参考，使用 4,500 张训练、500 张测试。两个数据集各自训练权重。
- **优化**用 Charbonnier loss（平滑版的 L1，ε = 10⁻³）。论文使用 256×256 的 patch、batch size 2，做水平与竖直翻转。Adam 的学习率由 10⁻⁴ 以 cosine annealing 降到 10⁻⁶，并以单张 GTX 1080 Ti 从头训练。公开仓库另有各数据集的训练设置。 [论文 §4.1-4.2](https://arxiv.org/pdf/2203.01296#page=3) · [GitHub 训练设置](https://github.com/FanChiMao/HWMNet#train)

## 实验结果

下表摘录论文 Table 1-2。PSNR（dB）和 SSIM 越高越好，LPIPS 越低越好。FiveK 的比较表只列 PSNR 和 SSIM。 [论文 §4.3](https://arxiv.org/pdf/2203.01296#page=4)

**LOL**

| 方法 | PSNR ↑ | SSIM ↑ | LPIPS ↓ |
| --- | --- | --- | --- |
| KinD++ | 21.30 | 0.82 | 0.16 |
| MIRNet | 24.14 | 0.83 | 0.13 |
| LLFlow | **25.19** | **0.93** | **0.11** |
| **HWMNet** | 24.24 | 0.85 | 0.12 |

**MIT-Adobe FiveK**

| 方法 | PSNR ↑ | SSIM ↑ |
| --- | --- | --- |
| DeepUPE | 23.04 | 0.893 |
| MIRNet | 23.73 | **0.925** |
| **HWMNet** | **24.44** | 0.914 |

LOL 的三项指标在论文表格里都排第二，LLFlow 的 PSNR 高 0.95 dB。在 400×592 的彩色输入上，HWMNet 的运算量是 **0.92T FLOPs**，低于 LLFlow 的 1.05T 和 MIRNet 的 2.84T。FiveK 上，HWMNet 比 MIRNet 高 0.71 dB，SSIM 则低 0.011。

![LOL 视觉对比，包含低光输入、各增强方法、HWMNet 和正常曝光的参考图像](./images/visual-comparison.png)

*LOL 测试集的视觉对比。这个例子可以分开看亮度、阴影里的细节，以及各方法的色彩还原。图引自论文 Fig. 3。*

## 实际使用时会遇到什么

四层架构有三次二倍下采样，最深一层的小波变换还需要偶数的高度和宽度。所以公开的 `demo.py` 先用反射填充，把输入高宽补到 **16 的倍数**，推理后再裁回原尺寸。 [推理脚本](https://github.com/FanChiMao/HWMNet/blob/main/demo.py#L62)

LOL 的参考是正常曝光，FiveK 则是专家 C 的后期调整风格。两组分数描述的是模型各自接近参考图像的程度，遇到不同相机的色彩处理、极暗噪点或全黑区域时，能恢复的细节仍取决于输入里留下的信号。
