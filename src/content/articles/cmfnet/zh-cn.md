---
title: 'CMFNet 论文解读：用三种注意力做去雨滴、去雾和去模糊'
description: 'CMFNet 是一个在 ICIP 2023 发表的多分支图像修复模型。这篇从视网膜神经节细胞的启发出发，拆解三种注意力、混合跳跃连接，以及同一套架构在三种修复任务上的表现。'
date: '2026-12-14'
coAuthor: 'gpt'
topic: 'restoration'
tags: ['图像修复', '去雨滴', '注意力机制', '论文解读']
cover: ./images/cover.png
coverAlt: 'CMFNet 架构图，输入图像经过通道、像素与空间注意力三条分支，再融合成修复图像'
lab: ['derain/cmfnet-deraindrop', 'dehaze/cmfnet-dehaze', 'deblur/cmfnet-deblur']
links:
  paper: 'https://ieeexplore.ieee.org/document/10222907'
  arxiv: 'https://arxiv.org/abs/2206.02748'
  code: 'https://github.com/FanChiMao/CMFNet'
  video: 'https://youtu.be/8UCxeuP2A_Q'
  slides: 'https://docs.google.com/presentation/d/1h4Y2CMxx7j6V72kWG5fD_S9Tzn1Vzguh/edit'
---

CMFNet（Compound Multi-branch Feature Fusion Network）是我和 Tsung-Jung Liu、Kuan-Hsien Liu 两位老师一起开发的图像修复模型。**ICIP 2023 的会议版聚焦去雨滴**，较完整的 arXiv 预印本也收录了去雾和去模糊的实验。这篇从预印本的设计出发，看看三条分支各自看到了什么，以及合在一起能改善哪些地方。 [ICIP 2023 会议发表](https://rc.signalprocessingsociety.org/conferences/icip-2023/spsicip23vid0137) · [arXiv 预印本](https://arxiv.org/html/2206.02748)

## 为什么用同一套架构做三种修复

隔着沾有雨滴的玻璃拍照，雨滴会折射、遮住局部背景。雾则会降低整体对比，甚至让远方景物只剩轮廓。运动模糊把曝光期间的画面叠在一起，边缘沿着移动方向被抹开。

这三种退化需要不同的线索。去雨滴时，局部区域和边缘很重要。去雾时，大范围的亮度与对比变化也值得参考。CMFNet 让同一套网络同时保留这些线索，再针对各任务分别训练权重。

## 从视网膜想到三种注意力

三条分支的设计取材自视网膜神经节细胞的并行信号通路。把模型的特征写成 `C × H × W`，可以用注意力掩码的形状来理解三条分支的分工。

| 生物视觉的启发 | 分支 | 掩码大小 | 权重怎么用 |
| --- | --- | --- | --- |
| M-cells | 通道注意力（CA） | `C × 1 × 1` | 对空间做全局平均池化，每个通道分到一个权重 |
| P-cells | 像素注意力（PA） | `C × H × W` | 每个位置的每个通道都有自己的权重，保留最细的空间区分 |
| K-cells | 空间注意力（SA） | `1 × H × W` | 沿通道汇总信息，每个位置的权重由所有通道共用 |

例如雨滴边缘落在画面右下角，空间注意力可以替那一区调整权重，像素注意力还能进一步挑出该位置的特定通道。通道注意力则看整张图的统计，调整某类特征的整体比重。这组对应提供的是网络设计的灵感。 [预印本 §3.2](https://arxiv.org/html/2206.02748#S3.SS2)

## CMFNet 的架构

![CMFNet 整体架构，三条 U-Net 分支各接 RAM，图像与特征分别融合后重建](./images/architecture.png)

*CMFNet 整体架构。每条分支都看到同一张输入图像，RAM 同时输出 RGB 图像和特征图。图引自预印本 Fig. 1。*

1. **三条 U-Net** 各用两层 3×3 卷积和 PReLU 提取浅层特征，再经过三个尺度。每个尺度用三个对应的注意力块，解码端通过同尺度的跳跃连接接回细节。
2. **残差注意力模块（RAM）** 从每条分支产生一张阶段性的 RGB 图像，并用这张图像生成掩码，调节要送到最终重建层的特征。
3. **最终重建** 先把三张 RGB 图像交给混合跳跃连接（MSC），同时把三组特征沿通道拼接。两路各用 3×3 卷积投影成 RGB，最后相加得到修复结果。 [预印本 §3.1](https://arxiv.org/html/2206.02748#S3.SS1)

![单条 U-Net 分支的三尺度编码器、解码器和跳跃连接](./images/branch.png)

*单条分支的 U-Net。三条分支共用这个架构设计，各自使用不同的注意力模块。图引自预印本 Fig. 2。*

### Mixed Skip Connection 怎么融合三张图像

![混合跳跃连接将像素分支乘上 a，其余两条各乘上 (1−a)/2，再加总](./images/msc.png)

*混合跳跃连接（MSC）。Sigmoid 将可学习参数转换为介于 0 和 1 的权重。图引自预印本 Fig. 3。*

三张分支图像各有自己的观察角度。MSC 让像素分支拿到权重 `a`，把剩下的权重平分给通道和空间分支，三个权重加起来是 1。以下用 PyTorch 写出这个融合步骤。

```python
import torch


def mixed_skip(channel_image, pixel_image, spatial_image, theta):
    pixel_weight = torch.sigmoid(theta)
    other_weight = (1 - pixel_weight) / 2
    return pixel_weight * pixel_image + other_weight * (channel_image + spatial_image)
```

`theta` 是一个通过反向传播更新的标量。同一组训练好的权重会把相同比例用在每张图像上。图中依位置或通道变动的注意力，仍然由前面三条分支负责。

## 训练方式

- **数据**。去雨滴使用 DeRainDrop。去雾用 I-Haze 与 O-Haze 训练，在 Dense-Haze 测试。去模糊用 GoPro 训练，同一组去模糊权重也在 HIDE 测试。
- **设置**。预印本的实验设置是基础通道数 96、256×256 裁剪、batch size 2，采用随机翻转与旋转。以 Adam 从头训练，学习率由 2×10⁻⁴ 以 cosine annealing 降到 10⁻⁶。公开仓库也列出各任务的训练设置。 [预印本 §4.1-4.2](https://arxiv.org/html/2206.02748#S4) · [GitHub 训练设置](https://github.com/FanChiMao/CMFNet#train)

### 把 PSNR、SSIM 和边缘放进损失函数

逐像素的 L1 或 L2 容易把多种可能的细节平均掉。这里用 **PS loss** 同时考虑像素误差与局部结构，再用边缘损失对比修复结果与参考图像的拉普拉斯响应。

$$
\begin{aligned}
\mathcal{L}_{\mathrm{PS}} &= \frac{1 - \mathrm{SSIM}(X, Y)}{\mathrm{PSNR}(X, Y) + 0.005} \\[0.4em]
\mathcal{L}_{\mathrm{edge}} &= \sqrt{\lVert \Delta X - \Delta Y \rVert^2 + \varepsilon^2}, \quad \varepsilon = 10^{-3} \\[0.4em]
\mathcal{L}_{\mathrm{total}} &= \mathcal{L}_{\mathrm{PS}} + 0.05\,\mathcal{L}_{\mathrm{edge}}
\end{aligned}
$$

PSNR 和 SSIM 都是越高越好。对正的分母来说，提高 SSIM 会让分子变小，提高 PSNR 会让分母变大，两者都朝降低损失的方向走。 [预印本 §3.4](https://arxiv.org/html/2206.02748#S3.SS4)

## 实验结果

下表摘录 **arXiv 预印本 Table 1-3**，格式是 PSNR（dB）/ SSIM。去雨滴的分数以 DeRainDrop testA 的 Y 亮度通道计算。 [预印本 §4.3-4.5](https://arxiv.org/html/2206.02748#S4.SS3)

| 任务 | 测试集 | CMFNet | 对比方法 |
| --- | --- | --- | --- |
| 去雨滴 | DeRainDrop testA | 31.49 / **0.933** | DeRaindrop 31.57 / 0.902 |
| 去雾 | Dense-Haze | 14.46 / **0.533** | AECR-Net 15.80 / 0.466 |
| 运动去模糊 | GoPro | 30.54 / 0.913 | MPRNet 32.66 / 0.959 |
| 运动去模糊 | HIDE | 28.23 / 0.882 | MPRNet 30.96 / 0.939 |

去雨滴和去雾的 SSIM 都是各自表中的最高分。去模糊的差距比较大，在 GoPro 和 HIDE 上分别低 MPRNet 2.12 dB 和 2.73 dB。

![DeRainDrop 测试图像的去雨滴比较，包含带有雨滴的输入、其他方法、CMFNet 与参考图像](./images/visual-comparison.png)

*DeRainDrop testB 的视觉对比。可以沿着背景的轮廓，观察雨滴遮住的区域被补回多少。图引自预印本 Fig. 6。*

### 消融实验：融合有多少帮助

预印本 Table 4 用 GoPro 做短训练，采 128×128 裁剪、2×10⁴ 次迭代。这组分数用来观察模块差异。

| 设置 | PSNR | SSIM |
| --- | --- | --- |
| 单分支 PA + L1 | 28.63 | 0.868 |
| 三分支 + L1 | 28.88 | 0.873 |
| 三分支 + PS loss | 28.90 | 0.881 |
| 三分支 + PS loss + 等权重跳跃连接（ASC） | 29.08 | 0.886 |
| 三分支 + PS loss + 混合跳跃连接（MSC） | **29.16** | **0.887** |

从最强的单分支 PA 加到三条分支，在 L1 设置下增加了 0.25 dB。换成 PS loss 后，SSIM 增加 0.008。MSC 比等权重跳跃连接再多 0.08 dB，这是可学习权重在该去模糊设置下带来的提升。 [预印本 §4.6](https://arxiv.org/html/2206.02748#S4.SS6)

## 同一架构能推广到哪些场景

这组实验验证的是**架构可以跨任务使用**。三种退化仍各自需要训练数据和权重，实验也分别在对应的数据集评估。如果雾和雨滴同时出现在一张图里，表中的分数无法推断混合退化的修复效果。
