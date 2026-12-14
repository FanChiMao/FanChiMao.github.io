---
title: 'SRMNet 论文解读：用 M-Net 与选择性残差块做真实图像去噪'
description: 'SRMNet 是我在 EUSIPCO 2022 发表的真实图像去噪模型。这篇介绍它想解决的问题、从 U-Net 改良而来的 M-Net 架构、取代密集连接的 Selective Residual Block，以及在合成与真实噪声数据集上的实验结果。'
date: '2026-12-14'
topic: 'denoising'
tags: ['图像去噪', '真实噪声', 'CNN', '论文解读']
cover: ./images/cover.png
coverAlt: 'SRMNet 的整体架构图：四层的 M-Net，每层有 Selective Residual Block，最后用 SKFF 融合多尺度特征'
lab: 'denoise/srmnet-real'
links:
  paper: 'https://ieeexplore.ieee.org/document/9909521'
  arxiv: 'https://arxiv.org/abs/2203.01645'
  code: 'https://github.com/FanChiMao/SRMNet'
  video: 'https://youtu.be/uju2fSa44h4'
  slides: 'https://docs.google.com/presentation/d/1UCFud_-NsZs6pIxFCtFe3IevMjfifO_Q/edit?usp=sharing'
---

SRMNet（Selective Residual M-Net）是我在中兴大学读硕士时，和 Tsung-Jung Liu、Kuan-Hsien Liu 两位老师一起发表在 **EUSIPCO 2022** 的图像去噪模型，也是我硕士论文的核心架构。这篇整理它的动机、设计思路和实验结果。

## 真实噪声比高斯噪声难在哪

去噪研究最常用的设定是加性白高斯噪声（AWGN）：每个像素加上独立同分布的随机值，强度只由一个 σ 决定。这很适合做实验，但和相机实际拍出来的噪声差别很大。

手机在暗处拍照时，噪声来自光子本身的随机性（shot noise）、传感器的热噪声和读出噪声，接着还要经过去马赛克、白平衡、色调曲线和压缩。结果是噪声强度会随亮度变化、在颜色通道之间相互关联，而且有空间上的结构。只用 AWGN 训练的模型，遇到这种噪声通常效果有限。

所以 SRMNet 是一个**盲去噪**（blind denoising）模型：测试时不需要知道噪声强度，同一套架构分别用合成的高斯噪声和真实的手机噪声（SIDD 数据集）训练。 [论文 §1](https://arxiv.org/html/2203.01645#S1)

## 动机：准确度与计算量的平衡

当时表现好的 CNN 去噪模型，很多都建立在 **Residual Dense Block（RDB）** 上，例如 DHDN、DIDN、RDUNet。RDB 把前面每一层的输出都拼接（concatenate）起来往后传，特征很丰富，代价是通道数一路变大，计算量也跟着膨胀：论文对比表中这几个模型都在 800G 到 1500G FLOPs 之间（256×256 输入）。 [论文 Table 1](https://arxiv.org/html/2203.01645#S4.T1)

而多叠几层换来的分数提升往往很小。SRMNet 想回答的问题是：能不能保留这类架构的优点，但把计算量大幅降下来？做法有两个：

1. 用 **M-Net** 取代单纯的 U-Net，让每一层都能直接看到不同分辨率的原始输入。
2. 用 **Selective Residual Block（SRB）** 取代 RDB，把“拼接”换成“加权融合”。

## SRMNet 的架构

![SRMNet 整体架构](./images/architecture.png)

*SRMNet 的整体架构。橙色箭头是 SR Block，绿色箭头是 Pixel (Un)Shuffle，黑色细箭头是双线性缩放，最右边的 SKFF 融合四个尺度的输出。*

整体是一个四层的层级式架构，第一层的特征通道数是 96：

- **编码器**：每一层先经过 SRB 提取特征，再用 Pixel Unshuffle 把分辨率减半。
- **M-Net 的“左腿”**：输入图像同时用双线性插值缩小成 1/2、1/4、1/8，各自经过一个共享权重的 3×3 卷积后，拼接到对应层的特征上。这样较深的层除了上一层传下来的特征，也能直接看到该分辨率的原始图像。
- **解码器**：用 Pixel Shuffle 把分辨率放大，和编码器同一层的特征拼接后，再经过一个 SRB。
- **多尺度融合**：解码器每一层的输出都放大回原始分辨率，最后用 **SKFF**（Selective Kernel Feature Fusion）融合四个尺度，经过 3×3 卷积后加回输入图像，也就是模型学的是“噪声残差”。 [论文 §3.2](https://arxiv.org/html/2203.01645#S3.SS2) · [SRMNet 实现](https://github.com/FanChiMao/SRMNet/blob/main/SRMNet.py#L139)

### 从 M-Net 借来的想法

M-Net 最早是为医学图像分割提出的，之后也被用在指纹图像去噪。它的特点是在 U-Net 的左右两侧多了两条“腿”，把不同分辨率的输入直接接进每一层。

直接搬来做去噪有两个问题，SRMNet 各做了一个改动：

1. **下采样方式太单一**：原本的 M-Net 在 U-Net 主干和两侧都用 2×2 max pooling。SRMNet 改成主干用 Pixel Unshuffle、侧边用双线性插值，让拼接在一起的两种特征来源更多样。
2. **拼接太多、太贵**：原本的 M-Net 在解码端把高维特征全部拼接，浅层的通道数特别大，参数和计算量都很高，原作者只好靠缩小输入尺寸和特征维度来压。SRMNet 在最后改用 SKFF 做加权融合，不需要把所有特征叠在一起。 [论文 §3.1](https://arxiv.org/html/2203.01645#S3.SS1)

### Selective Residual Block

![Selective Residual Block：下方是三组 conv、ReLU、SKFF，加上 1×1 卷积的长距离残差连接；上方放大的是 SKFF 的运作方式](./images/srb.png)

*Selective Residual Block。下方是整个模块，上方放大的是 SKFF：两个输入相加、全局平均池化、生成两组通道权重，经过 softmax 后各自加权再相加。*

SRB 是从 RDB 改来的。RDB 在每一层把“输入”和“这一层的输出”拼接起来，通道数一层层变多；SRB 则是把这两者交给 SKFF，让模型自己决定每个通道要更信任哪一边：

1. 把残差特征 f_r 和主干特征 f_m 相加，做全局平均池化，得到每个通道的统计值。
2. 经过一层卷积和 PReLU 压缩，再分成两支卷积，生成两组通道权重 v1、v2。
3. 在两组权重之间做 softmax，所以同一个通道的 v1 + v2 = 1。
4. 用权重分别乘上 f_r、f_m 后相加，得到输出。

因为是相加而不是拼接，**通道数保持不变**，后面的卷积不会越来越胖。三个这样的子模块之后，再接一个卷积，并加上一条带 1×1 卷积的长距离残差连接。 [论文 §3.3](https://arxiv.org/html/2203.01645#S3.SS3)

代码里这个改动只有一行，原本 RDB 的写法还留在注释里： [DenseLayer 实现](https://github.com/FanChiMao/SRMNet/blob/main/SRMNet.py#L109)

```python
class DenseLayer(nn.Module):
    def __init__(self, in_channels, out_channels):
        super().__init__()
        self.conv = nn.Conv2d(in_channels, out_channels, kernel_size=3, padding=1)
        self.relu = nn.ReLU(inplace=True)
        self.sk = SKFF(out_channels, height=2, reduction=8)

    def forward(self, x):
        x1 = self.relu(self.conv(x))
        # output = torch.cat([x, x1], 1)   # RDB：拼接，通道数变多
        return self.sk((x, x1))             # SRB：加权融合，通道数不变
```

### 用 Pixel (Un)Shuffle 缩放

![Pixel Unshuffle 与 Pixel Shuffle：上方把空间上的像素重新排到通道维度再用 1×1 卷积，下方是反向的过程](./images/resizing.png)

*缩放模块。上方是 Pixel Unshuffle（下采样），下方是 Pixel Shuffle（上采样），两者后面都接一个 1×1 卷积调整通道数。*

Pixel Unshuffle 把每个 2×2 区块的四个像素搬到通道维度，分辨率减半但**不丢失任何信息**；Pixel Shuffle 则反过来。和 max pooling 或步长卷积相比，这样的缩放不会在下采样时直接舍弃像素。

论文里也提到一个细节：较深的层里，来自双线性插值的特征比例比 Pixel Unshuffle 的少，可能造成不平衡。这些特征接着会经过 SRB，由其中的 SKFF 调高双线性特征的权重，把比例拉回平衡。 [论文 §3.4](https://arxiv.org/html/2203.01645#S3.SS4)

## 训练方式

同一个架构分别训练两个模型：

- **高斯噪声**：和 SUNet 相同的设定，使用 DIV2K 的 800 张训练图像，每张随机裁剪 100 个 256×256 的 patch，加上 σ 介于 5 到 50 的随机高斯噪声。
- **真实噪声**：使用 SIDD 数据集的 320 张高分辨率图像（手机实拍的噪声图像与对应的干净图像），同样切成 256×256 的 patch。
- **损失函数**：Charbonnier loss，也就是平滑版的 L1，ε 设为 10⁻³。
- **优化**：Adam，学习率从 10⁻⁴ 经 3 个 epoch 的 warmup 后，以 cosine 衰减到 10⁻⁶，共 100 个 epoch。
- **硬件**：单张 GTX 1080 Ti，PyTorch 1.8.0，从头训练。 [论文 §4.1-4.2](https://arxiv.org/html/2203.01645#S4.SS1) · [training.yaml](https://github.com/FanChiMao/SRMNet/blob/main/training.yaml)

## 实验结果

### 高斯噪声

测试集是 CBSD68 和 Kodak24，表格是 PSNR（dB）/ SSIM，数字取自论文的 Table 1。这里列出和 SRMNet 最接近的几个模型： [论文 Table 1](https://arxiv.org/html/2203.01645#S4.T1)

**CBSD68**

| 方法 | σ = 10 | σ = 30 | σ = 50 |
| --- | --- | --- | --- |
| DnCNN | 36.12 / 0.951 | 30.32 / 0.861 | 27.92 / 0.788 |
| FFDNet | 36.14 / 0.954 | 30.31 / 0.860 | 27.96 / 0.788 |
| DHDN | 36.05 / 0.953 | 30.12 / 0.858 | 27.71 / 0.787 |
| DIDN | 36.48 / 0.957 | 30.71 / 0.870 | 28.35 / 0.804 |
| RDUNet | 36.48 / 0.951 | 30.72 / 0.872 | 28.38 / 0.807 |
| **SRMNet** | 36.46 / **0.961** | 30.72 / **0.878** | 28.38 / **0.814** |

**Kodak24**

| 方法 | σ = 10 | σ = 30 | σ = 50 |
| --- | --- | --- | --- |
| DnCNN | 36.58 / 0.945 | 31.28 / 0.858 | 28.94 / 0.792 |
| FFDNet | 36.80 / 0.946 | 31.39 / 0.860 | 29.10 / 0.795 |
| DHDN | 37.30 / 0.951 | 31.98 / 0.874 | 29.72 / 0.817 |
| DIDN | 37.32 / 0.950 | 31.97 / 0.872 | 29.72 / 0.816 |
| RDUNet | 37.29 / 0.951 | 31.97 / 0.874 | 29.72 / 0.818 |
| **SRMNet** | 37.29 / **0.957** | 31.97 / **0.882** | 29.72 / **0.826** |

**计算量**（256×256 彩色图像）

| 方法 | FLOPs |
| --- | --- |
| DnCNN | 36G |
| RDUNet | 807G |
| DHDN | 1019G |
| DIDN | 1121G |
| RDN | 1490G |
| **SRMNet** | **285G** |

几点观察：

- **PSNR 和最好的 RDB 类模型几乎持平**，差距都在 0.03 dB 以内。
- **SSIM 在两个数据集、三个噪声强度都是最高**，代表结构和纹理保留得比较好。我认为这来自 M-Net 让每一层都能直接看到原始图像的不同分辨率。
- **计算量大约只有 RDUNet 的 35%、DIDN 的 25%**。在差不多的分数下，这是 SRMNet 最主要的优势。

### 真实噪声

SIDD 用 1280 个验证 patch 测试；DND 则是用 SIDD 训练好的模型直接去测，没有用 DND 的数据训练。数字取自论文 Table 2，标 ∗ 的方法使用了额外的训练数据： [论文 Table 2](https://arxiv.org/html/2203.01645#S4.T2)

| 方法 | SIDD | DND |
| --- | --- | --- |
| DnCNN | 23.66 / 0.583 | 32.43 / 0.790 |
| BM3D | 25.65 / 0.685 | 34.51 / 0.851 |
| CBDNet∗ | 30.78 / 0.801 | 38.06 / 0.942 |
| RIDNet∗ | 38.71 / 0.951 | 39.26 / 0.953 |
| VDN | 39.28 / 0.956 | 39.39 / 0.952 |
| CycleISP∗ | 39.52 / 0.957 | 39.56 / 0.956 |
| MPRNet | 39.71 / 0.958 | 39.80 / 0.954 |
| MIRNet | 39.72 / 0.959 | 39.88 / 0.956 |
| **SRMNet** | **39.72 / 0.959** | 39.44 / 0.951 |

在 SIDD 上，SRMNet 和当时最好的 MIRNet 分数相同。速度上的差距更明显（论文 Table 3，在 GTX 1080 Ti 上测量）： [论文 Table 3](https://arxiv.org/html/2203.01645#S4.T3)

| 方法 | SIDD PSNR | FLOPs | 推理时间 |
| --- | --- | --- | --- |
| MIRNet | 39.72 | 787G | 212.94 ms |
| MPRNet | 39.71 | 574G | 128.77 ms |
| **SRMNet** | **39.72** | **285G** | **71.29 ms** |

SRMNet 只用了 MIRNet 约 36% 的计算量，速度大约快 3 倍。

不过在 DND 上，SRMNet 的 39.44 dB 就落后 MIRNet、MPRNet 和几个用了额外数据的方法。DND 是用不同的相机拍摄，SRMNet 只看过 SIDD 的手机噪声，这个结果说明它对没见过的相机，泛化能力还有提升空间。

### 视觉对比

![上排是 CBSD68 的高斯噪声对比，SRMNet 为 28.39/0.874；下排是 SIDD 的真实噪声对比，SRMNet 为 36.86/0.952](./images/visual-comparison.png)

*上排是 CBSD68 的高斯噪声，下排是 SIDD 的真实噪声（PSNR/SSIM 以局部区块计算）。两组对比中 SRMNet 的 PSNR 和 SSIM 都是最高。*

下排可以看到，只用高斯噪声训练的 DnCNN 面对真实噪声几乎没有作用（20.76 dB），这正是真实噪声需要另外处理的原因。 [论文 Fig. 4](https://arxiv.org/html/2203.01645#S4.F4)

## 和 SUNet 的关系

SRMNet 和 SUNet 是我在同一段时间做的两个去噪模型，实验设定（DIV2K、CBSD68、Kodak24）也相同，但方向不同：

- **SUNet** 尝试把 Swin Transformer 放进 UNet，主要用高斯噪声训练，输入大小固定为 256×256。
- **SRMNet** 是纯卷积架构，重点放在效率和真实噪声。因为只有卷积，输入大小只要是 8 的倍数即可，不受固定尺寸限制。

如果你的照片是手机在暗处拍的，AI 实验室里用 SIDD 训练的 SRMNet 通常会比 SUNet 更合适。
