---
title: 'SUNet 论文解读：把 Swin Transformer 放进 UNet 做图像去噪'
description: 'SUNet 是我在 ISCAS 2022 发表的图像去噪模型。这篇用通俗的方式介绍它的动机、Swin Transformer 与 UNet 的结合方式、为了避免棋盘格伪影设计的 Dual up-sample，以及训练方法和实验结果。'
date: '2026-12-14'
topic: 'denoising'
tags: ['图像去噪', 'Swin Transformer', 'UNet', '论文解读']
cover: ./images/cover.png
coverAlt: 'SUNet 的整体架构图：噪声图像经过 3×3 卷积、多个 Swin Transformer Block、Patch Merging 与 Dual up-sample，输出干净图像'
lab: 'denoise/sunet-awgn'
links:
  paper: 'https://ieeexplore.ieee.org/document/9937486'
  arxiv: 'https://arxiv.org/abs/2202.14009'
  code: 'https://github.com/FanChiMao/SUNet'
  video: 'https://youtu.be/XQsFxGaDTGk'
  slides: 'https://docs.google.com/presentation/d/1IEQ7OMPTLgxwpjmRmXZmleAHInwsCdhY/edit?usp=sharing'
---

SUNet 是我在中兴大学读硕士时，和 Tsung-Jung Liu、Kuan-Hsien Liu 两位老师一起发表在 **ISCAS 2022** 的图像去噪模型。这篇用比论文更通俗的方式，整理当时的动机、设计想法和实验结果。

## 图像去噪在解决什么问题

数字图像的噪声来自感光元件、模拟信号放大和压缩等环节。研究上最常用的设定是**加性白高斯噪声**（AWGN）：

$$
Y = X + N, \qquad N \sim \mathcal{N}(0,\, \sigma^2)
$$

$X$ 是干净图像，$Y$ 是我们拿到的噪声图像，$\sigma$ 越大噪声越强。去噪模型要做的，就是从 $Y$ 估计出 $X$。这是一个 ill-posed 问题：同一张噪声图像可能对应无数张干净图像，模型必须从大量数据中学到“自然图像应该长什么样子”。

2017 年的 DnCNN 之后，这个领域几乎都是卷积神经网络（CNN）的天下。但 2021 年 Swin Transformer 在分类、检测、分割等高层视觉任务上超越了 CNN，于是我想问一个很直接的问题：**它在图像修复这种低层任务上也行得通吗？** [论文 §I](https://arxiv.org/html/2202.14009#S1)

## 为什么选 Swin Transformer

一般的 Vision Transformer 会让每个 patch 都和所有 patch 计算注意力，计算量随图像面积平方增长。去噪需要处理高分辨率图像，这个代价太高。

Swin Transformer 的做法是把注意力限制在**固定大小的窗口**里（W-MSA），计算量变成和图像面积成正比；下一层再把窗口**错开半个窗口**（SW-MSA），让相邻窗口之间也能交换信息。两层一组，交替堆叠。

![Swin Transformer Layer：LayerNorm、W-MSA 或 SW-MSA、MLP 与残差连接](./images/swin-layer.png)

*Swin Transformer Layer。两层一组：第一层用普通窗口（W-MSA），第二层用错开的窗口（SW-MSA）。*

比起卷积固定大小的感受野，窗口注意力可以根据内容决定要参考哪些像素，这正是去噪需要的：在平坦区域大范围平均，在边缘和纹理处则要很小心。 [论文 §II-C](https://arxiv.org/html/2202.14009#S2.SS3) · [论文 §III-B](https://arxiv.org/html/2202.14009#S3.SS2)

## SUNet 的架构

SUNet 把 UNet 里的卷积模块，换成 Swin Transformer Block。整个网络分成三个部分：

![SUNet 整体架构](./images/architecture.png)

*SUNet 的整体架构。蓝色箭头是 Patch Merging（下采样），红色箭头是 Dual up-sample（上采样），黄色是 skip connection。*

1. **浅层特征提取**：一层 3×3 卷积，把 RGB 图像转成 96 个通道的特征，先抓颜色、纹理这类低频信息。
2. **UNet 特征提取**：编码器用 Swin Transformer Block 提取特征，用 Patch Merging 下采样（把 2×2 相邻的 patch 拼接起来，再用线性层调整通道数）；解码器用 Dual up-sample 上采样，并通过 skip connection 接回编码器同一层的特征。
3. **重建**：最后一层 3×3 卷积，把特征转回 RGB 图像。

训练时用的设定（`training.yaml`）：输入 256×256、patch 大小 4、窗口大小 8、embedding 维度 96，每个 Swin Transformer Block 有 8 层 Swin Transformer Layer、8 个注意力头。 [论文 §III-A](https://arxiv.org/html/2202.14009#S3.SS1) · [SUNet 实现](https://github.com/FanChiMao/SUNet/blob/main/model/SUNet_detail.py#L566)

### Dual up-sample：为什么不用转置卷积

我们参考的 Swin-UNet 用的是 patch expanding 来上采样，效果相当于转置卷积（transposed convolution）。转置卷积很容易产生**棋盘格伪影**（checkerboard artifacts）：输出像素被重叠覆盖的次数不均匀，在平滑区域会出现规律的格状纹路。对分类任务来说这无关紧要，但去噪的输出就是图像本身，这些纹路会直接被看到。

所以我设计了 **Dual up-sample**：同时走两条上采样路径，再把结果融合。

![Dual up-sample 模块：上方是 conv、PReLU、Bilinear、conv；下方是 conv、PReLU、PixelShuffle、conv；两者拼接后再用卷积融合](./images/dual-upsample.png)

*Dual up-sample。双线性插值的结果平滑但偏模糊，PixelShuffle 能保留细节但可能有规律性的瑕疵，两者互补。*

- **双线性插值**：不会有棋盘格，但结果偏平滑。
- **PixelShuffle**（亚像素卷积）：把通道重新排列成空间分辨率，可学习、保留细节。

两条路径的输出拼接后，用 1×1 卷积融合。以下是倍率为 2 时的代码（从源码简化，去掉了 token 和图像格式之间的转换）： [论文 §III-C](https://arxiv.org/html/2202.14009#S3.SS3) · [UpSample 实现](https://github.com/FanChiMao/SUNet/blob/main/model/SUNet_detail.py#L335)

```python
class UpSample(nn.Module):
    def __init__(self, in_channels, scale_factor=2):
        super().__init__()
        # 路径 1：PixelShuffle
        self.up_p = nn.Sequential(
            nn.Conv2d(in_channels, 2 * in_channels, 1, bias=False),
            nn.PReLU(),
            nn.PixelShuffle(scale_factor),
            nn.Conv2d(in_channels // 2, in_channels // 2, 1, bias=False))
        # 路径 2：双线性插值
        self.up_b = nn.Sequential(
            nn.Conv2d(in_channels, in_channels, 1),
            nn.PReLU(),
            nn.Upsample(scale_factor=scale_factor, mode='bilinear', align_corners=False),
            nn.Conv2d(in_channels, in_channels // 2, 1, bias=False))
        # 拼接后用 1x1 卷积融合
        self.conv = nn.Conv2d(in_channels, in_channels // 2, 1, bias=False)

    def forward(self, x):            # x: B x C x H x W
        x_p = self.up_p(x)           # B x C/2 x 2H x 2W
        x_b = self.up_b(x)           # B x C/2 x 2H x 2W
        return self.conv(torch.cat([x_p, x_b], dim=1))  # B x C/2 x 2H x 2W
```

## 训练方式

- **数据**：DIV2K 的 800 张训练图像（平均约 1920×1080），每张随机裁切 100 个 256×256 的 patch。
- **噪声**：每个 patch 加上 σ 随机介于 5 到 50 的高斯噪声，所以**一个模型处理所有噪声强度**，不用为每个 σ 各训练一个。
- **损失函数**：L1 loss（逐像素的绝对误差）。
- **优化**：Adam，学习率从 2×10⁻⁴ 经 warmup 后以 cosine 衰减到 10⁻⁶。
- **硬件**：论文实验用单张 GTX 1080 Ti，PyTorch 1.8.0，从头训练、不用任何预训练权重。 [论文 §IV-B](https://arxiv.org/html/2202.14009#S4.SS2) · [training.yaml](https://github.com/FanChiMao/SUNet/blob/main/training.yaml)

## 实验结果

测试集是 CBSD68（68 张彩色图像）和 Kodak24（24 张），噪声强度 σ = 10、30、50。下表是 PSNR（dB）/ SSIM，数字取自论文的 Table I： [论文 Table I](https://arxiv.org/html/2202.14009#S3.T1)

**CBSD68**

| 方法 | σ = 10 | σ = 30 | σ = 50 |
|---|---|---|---|
| DnCNN | 36.12 / 0.951 | 30.32 / 0.861 | 27.92 / 0.788 |
| FFDNet | 36.14 / 0.954 | 30.31 / 0.860 | 27.96 / 0.788 |
| DHDN | 36.05 / 0.953 | 30.12 / 0.858 | 27.71 / 0.787 |
| RDUNet | 36.48 / 0.951 | 30.72 / 0.872 | 28.38 / 0.807 |
| **SUNet** | 35.94 / **0.958** | 30.28 / 0.870 | 27.85 / 0.799 |

**Kodak24**

| 方法 | σ = 10 | σ = 30 | σ = 50 |
|---|---|---|---|
| DnCNN | 36.58 / 0.945 | 31.28 / 0.858 | 28.94 / 0.792 |
| FFDNet | 36.80 / 0.946 | 31.39 / 0.860 | 29.10 / 0.795 |
| DHDN | 37.30 / 0.951 | 31.98 / 0.874 | 29.72 / 0.817 |
| RDUNet | 37.29 / 0.901 | 31.97 / 0.874 | 29.72 / 0.818 |
| **SUNet** | 36.79 / **0.953** | 31.82 / **0.899** | 29.54 / 0.810 |

**模型大小与计算量**（256×256 彩色图像）

| 方法 | 参数量 | FLOPs |
|---|---|---|
| DnCNN | 558K | 36G |
| FFDNet | 854K | 18G |
| DHDN | 168M | 1019G |
| RDUNet | 166M | 807G |
| **SUNet** | 99M | **30G** |

老实说，SUNet 的 PSNR 并没有全面胜出：最强的 RDUNet 和 DHDN 大约高 0.2 到 0.6 dB。我认为这篇真正有意思的地方在两点：

1. **SSIM 很有竞争力**：在 CBSD68 σ=10、Kodak24 σ=10 和 σ=30 都是最高。SSIM 衡量结构相似度，比 PSNR 更接近人眼的感受，说明 SUNet 保留边缘与纹理的能力不错。
2. **计算量小很多**：SUNet 只需要 30G FLOPs，大约是 RDUNet 的 3.7%、DHDN 的 3%，甚至比 DnCNN 还少。原因是 Swin Transformer 在下采样后的 token 上运算，而这些 CNN 在全分辨率上做卷积。

![σ=50 的视觉比较：SUNet 的 PSNR 27.55 为最高](./images/visual-comparison.png)

*CBSD68 中一张图像在 σ=50 下的比较（PSNR/SSIM 以局部区块计算）。SUNet 的 PSNR 为 27.55，是所有方法中最高的。*

## 限制：固定的 256×256 输入

SUNet 最常被问到的问题是：“为什么只能输入 256×256？”

原因在 Swin Transformer 的实现：错开窗口时需要的**注意力掩码**（attention mask）是在建立模型时，按照训练分辨率预先算好的。换一个尺寸，掩码就对不上了。所以仓库里另外提供了 `demo_any_resolution.py`，用重叠的滑动窗口切块处理任意大小的图像，避免块与块之间出现接缝。 [demo_any_resolution.py](https://github.com/FanChiMao/SUNet/blob/main/demo_any_resolution.py)

另一个限制是参数量：99M 在比较表中是最大的。这是因为自注意力的权重不像卷积核那样在空间上共享，每一层都需要自己的投影矩阵。
