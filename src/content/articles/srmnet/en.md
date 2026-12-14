---
title: 'SRMNet Explained: Real Image Denoising with an M-Net and Selective Residual Blocks'
description: 'SRMNet is the real image denoiser I published at EUSIPCO 2022. This article covers the problem it targets, the M-Net architecture it builds on U-Net, the Selective Residual Block that replaces dense connections, and its results on synthetic and real noise.'
date: '2026-12-14'
topic: 'denoising'
tags: ['Image denoising', 'Real noise', 'CNN', 'Paper explained']
cover: ./images/cover.png
coverAlt: 'The SRMNet architecture: a four-level M-Net with a Selective Residual Block at each level, and SKFF fusing the scales at the end'
lab: 'denoise/srmnet-real'
links:
  paper: 'https://ieeexplore.ieee.org/document/9909521'
  arxiv: 'https://arxiv.org/abs/2203.01645'
  code: 'https://github.com/FanChiMao/SRMNet'
  video: 'https://youtu.be/uju2fSa44h4'
  slides: 'https://docs.google.com/presentation/d/1UCFud_-NsZs6pIxFCtFe3IevMjfifO_Q/edit?usp=sharing'
---

SRMNet (Selective Residual M-Net) is an image denoising model I published at **EUSIPCO 2022** during my master's at National Chung Hsing University, with Tsung-Jung Liu and Kuan-Hsien Liu. It is also the core architecture of my master's thesis. This article goes through the motivation, the design and the results.

## Why real noise is harder than Gaussian noise

The most common setting in denoising research is additive white Gaussian noise (AWGN): every pixel gets an independent random value, and a single σ sets the strength. It is convenient for experiments, but it is far from what a camera actually produces.

When a phone shoots in the dark, the noise comes from the randomness of light itself (shot noise), plus thermal and read noise in the sensor. Then it goes through demosaicing, white balance, tone curves and compression. The result is noise whose strength depends on brightness, which is correlated across colour channels, and which has spatial structure. A model trained only on AWGN usually does little against it.

So SRMNet is a **blind denoiser**: it does not need to know the noise level at test time, and the same architecture is trained once on synthetic Gaussian noise and once on real smartphone noise (the SIDD dataset). [Paper §1](https://arxiv.org/html/2203.01645#S1)

## The motivation: accuracy versus computation

Many of the best CNN denoisers at the time were built on the **Residual Dense Block (RDB)**: DHDN, DIDN and RDUNet, for example. An RDB concatenates the outputs of all previous layers and passes them on. The features are rich, but the channel count keeps growing, and so does the computation: in the paper's comparison these models sit between 800G and 1500G FLOPs for a 256×256 input. [Paper Table 1](https://arxiv.org/html/2203.01645#S4.T1)

Stacking more layers often buys very little extra score. SRMNet asks whether it can keep what is good about these architectures while cutting the computation sharply. It does two things:

1. It uses an **M-Net** instead of a plain U-Net, so every level sees the original input at its own resolution.
2. It replaces the RDB with a **Selective Residual Block (SRB)**, which swaps concatenation for weighted fusion.

## The SRMNet architecture

![The SRMNet architecture](./images/architecture.png)

*The SRMNet architecture. Orange arrows are SR Blocks, green arrows are Pixel (Un)Shuffle, thin black arrows are bilinear resizing, and the SKFF on the right fuses the outputs of all four scales.*

It is a four-level hierarchy with 96 feature channels at the first level:

- **Encoder**: each level extracts features with an SRB, then halves the resolution with Pixel Unshuffle.
- **The M-Net's "left leg"**: the input image is also bilinearly scaled to 1/2, 1/4 and 1/8. Each copy goes through a shared 3×3 convolution and is concatenated onto the features of the matching level. Deeper levels therefore see the original image at their own resolution, not only what the level above passed down.
- **Decoder**: Pixel Shuffle doubles the resolution, the result is concatenated with the encoder features of the same level, and another SRB follows.
- **Multi-scale fusion**: every decoder level is scaled back to full resolution, and **SKFF** (Selective Kernel Feature Fusion) fuses the four scales. A 3×3 convolution follows, and the result is added back to the input, so the model learns the noise residual. [Paper §3.2](https://arxiv.org/html/2203.01645#S3.SS2) · [SRMNet code](https://github.com/FanChiMao/SRMNet/blob/main/SRMNet.py#L139)

### What SRMNet borrows from M-Net

M-Net was first proposed for medical image segmentation and later used for fingerprint denoising. Its signature is two extra "legs" on either side of the U-Net that feed inputs at different resolutions straight into every level.

Taking it as is for denoising has two problems, and SRMNet changes one thing for each:

1. **One kind of down-sampling everywhere**: the original M-Net uses 2×2 max pooling both in the U-Net path and in the legs. SRMNet uses Pixel Unshuffle in the main path and bilinear scaling in the leg, so the two feature sources it concatenates are more varied.
2. **Too much concatenation**: the original M-Net concatenates high-dimensional features throughout the decoder, so the shallow levels get very wide and costly. Its authors had to shrink the input size and feature dimensions to cope. SRMNet ends with SKFF instead, a weighted fusion that does not stack all the features together. [Paper §3.1](https://arxiv.org/html/2203.01645#S3.SS1)

### The Selective Residual Block

![The Selective Residual Block: three groups of conv, ReLU and SKFF below, with a long residual connection through a 1×1 convolution; above, a close-up of how SKFF works](./images/srb.png)

*The Selective Residual Block. Below is the whole block; above is a close-up of SKFF: the two inputs are summed, globally average-pooled, turned into two sets of channel weights, passed through a softmax, and used to weight and sum the inputs.*

The SRB starts from the RDB. Where an RDB concatenates a layer's input with its output, so the channel count grows layer by layer, an SRB hands both to SKFF and lets the model decide, channel by channel, which one to trust more:

1. Sum the residual feature f_r and the main feature f_m, then global-average-pool them into one statistic per channel.
2. Compress that with a convolution and a PReLU, then split into two convolutions that produce two sets of channel weights, v1 and v2.
3. Apply a softmax across the two, so v1 + v2 = 1 for each channel.
4. Multiply f_r and f_m by their weights and sum them.

Because the inputs are added rather than concatenated, **the channel count stays the same**, and the convolutions after it do not keep getting wider. Three of these sub-blocks are followed by a convolution and a long residual connection through a 1×1 convolution. [Paper §3.3](https://arxiv.org/html/2203.01645#S3.SS3)

In the code the change is a single line, and the RDB version is still there as a comment: [DenseLayer code](https://github.com/FanChiMao/SRMNet/blob/main/SRMNet.py#L109)

```python
class DenseLayer(nn.Module):
    def __init__(self, in_channels, out_channels):
        super().__init__()
        self.conv = nn.Conv2d(in_channels, out_channels, kernel_size=3, padding=1)
        self.relu = nn.ReLU(inplace=True)
        self.sk = SKFF(out_channels, height=2, reduction=8)

    def forward(self, x):
        x1 = self.relu(self.conv(x))
        # output = torch.cat([x, x1], 1)   # RDB: concatenate, more channels
        return self.sk((x, x1))             # SRB: weighted fusion, same channels
```

### Resizing with Pixel (Un)Shuffle

![Pixel Unshuffle and Pixel Shuffle: above, spatial pixels are rearranged into channels and followed by a 1×1 convolution; below, the reverse](./images/resizing.png)

*The resizing module. Above is Pixel Unshuffle (down-sampling), below is Pixel Shuffle (up-sampling); both are followed by a 1×1 convolution to set the channel count.*

Pixel Unshuffle moves the four pixels of each 2×2 block into the channel dimension. The resolution halves but **no information is thrown away**; Pixel Shuffle does the reverse. Unlike max pooling or a strided convolution, nothing is discarded while down-sampling.

The paper also notes a detail: at deeper levels, the bilinear features make up a smaller share than the Pixel Unshuffle features, which can leave them unbalanced. These features then pass through an SRB, whose SKFF can raise the weight of the bilinear features and bring the two back into balance. [Paper §3.4](https://arxiv.org/html/2203.01645#S3.SS4)

## Training

The same architecture is trained twice:

- **Gaussian noise**: the same setup as SUNet. 800 DIV2K training images, 100 random 256×256 patches from each, with Gaussian noise of a random σ between 5 and 50.
- **Real noise**: 320 high-resolution images from SIDD (noisy smartphone photos and their clean counterparts), also cut into 256×256 patches.
- **Loss**: the Charbonnier loss, a smooth version of L1, with ε = 10⁻³.
- **Optimiser**: Adam, with the learning rate warmed up over 3 epochs to 10⁻⁴ and then decayed with a cosine schedule to 10⁻⁶, for 100 epochs.
- **Hardware**: a single GTX 1080 Ti with PyTorch 1.8.0, trained from scratch. [Paper §4.1-4.2](https://arxiv.org/html/2203.01645#S4.SS1) · [training.yaml](https://github.com/FanChiMao/SRMNet/blob/main/training.yaml)

## Results

### Gaussian noise

The test sets are CBSD68 and Kodak24. The tables show PSNR (dB) / SSIM, taken from Table 1 of the paper, for the models closest to SRMNet: [Paper Table 1](https://arxiv.org/html/2203.01645#S4.T1)

**CBSD68**

| Method | σ = 10 | σ = 30 | σ = 50 |
| --- | --- | --- | --- |
| DnCNN | 36.12 / 0.951 | 30.32 / 0.861 | 27.92 / 0.788 |
| FFDNet | 36.14 / 0.954 | 30.31 / 0.860 | 27.96 / 0.788 |
| DHDN | 36.05 / 0.953 | 30.12 / 0.858 | 27.71 / 0.787 |
| DIDN | 36.48 / 0.957 | 30.71 / 0.870 | 28.35 / 0.804 |
| RDUNet | 36.48 / 0.951 | 30.72 / 0.872 | 28.38 / 0.807 |
| **SRMNet** | 36.46 / **0.961** | 30.72 / **0.878** | 28.38 / **0.814** |

**Kodak24**

| Method | σ = 10 | σ = 30 | σ = 50 |
| --- | --- | --- | --- |
| DnCNN | 36.58 / 0.945 | 31.28 / 0.858 | 28.94 / 0.792 |
| FFDNet | 36.80 / 0.946 | 31.39 / 0.860 | 29.10 / 0.795 |
| DHDN | 37.30 / 0.951 | 31.98 / 0.874 | 29.72 / 0.817 |
| DIDN | 37.32 / 0.950 | 31.97 / 0.872 | 29.72 / 0.816 |
| RDUNet | 37.29 / 0.951 | 31.97 / 0.874 | 29.72 / 0.818 |
| **SRMNet** | 37.29 / **0.957** | 31.97 / **0.882** | 29.72 / **0.826** |

**Computation** (256×256 colour image)

| Method | FLOPs |
| --- | --- |
| DnCNN | 36G |
| RDUNet | 807G |
| DHDN | 1019G |
| DIDN | 1121G |
| RDN | 1490G |
| **SRMNet** | **285G** |

A few observations:

- **PSNR is essentially tied with the best RDB-based models**, always within 0.03 dB.
- **SSIM is the highest on both datasets at all three noise levels**, so structure and texture are kept better. I think this comes from the M-Net letting every level see the original image at its own resolution.
- **The computation is about 35% of RDUNet's and 25% of DIDN's.** For roughly the same scores, this is SRMNet's main advantage.

### Real noise

SIDD is tested on its 1,280 validation patches. DND is tested with the model trained on SIDD, without any DND training data. The numbers are from Table 2 of the paper; methods marked ∗ used extra training data: [Paper Table 2](https://arxiv.org/html/2203.01645#S4.T2)

| Method | SIDD | DND |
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

On SIDD, SRMNet matches MIRNet, the best model at the time. The speed difference is clearer (Table 3 of the paper, measured on a GTX 1080 Ti): [Paper Table 3](https://arxiv.org/html/2203.01645#S4.T3)

| Method | SIDD PSNR | FLOPs | Inference time |
| --- | --- | --- | --- |
| MIRNet | 39.72 | 787G | 212.94 ms |
| MPRNet | 39.71 | 574G | 128.77 ms |
| **SRMNet** | **39.72** | **285G** | **71.29 ms** |

SRMNet uses about 36% of MIRNet's computation and runs about 3 times faster.

On DND, though, SRMNet's 39.44 dB falls behind MIRNet, MPRNet and several methods that used extra data. DND was shot with different cameras and SRMNet has only seen SIDD's smartphone noise, so this shows there is room to improve how well it generalises to cameras it has not seen.

### Visual comparison

![Top row: Gaussian noise on CBSD68, SRMNet at 28.39/0.874. Bottom row: real noise on SIDD, SRMNet at 36.86/0.952](./images/visual-comparison.png)

*The top row is Gaussian noise on CBSD68 and the bottom row is real noise on SIDD (PSNR/SSIM measured on the crop). SRMNet has the highest PSNR and SSIM in both.*

The bottom row shows that DnCNN, trained only on Gaussian noise, does almost nothing against real noise (20.76 dB). That is exactly why real noise needs its own treatment. [Paper Fig. 4](https://arxiv.org/html/2203.01645#S4.F4)

## How it relates to SUNet

SRMNet and SUNet are two denoisers I worked on in the same period, with the same experimental setup (DIV2K, CBSD68, Kodak24), but they go in different directions:

- **SUNet** tries putting a Swin Transformer inside a UNet. It is trained mainly on Gaussian noise and takes a fixed 256×256 input.
- **SRMNet** is fully convolutional and focuses on efficiency and real noise. Since it is only convolutions, any input size that is a multiple of 8 works.

If your photo was taken on a phone in the dark, the SIDD-trained SRMNet in the AI Lab is usually a better fit than SUNet.
