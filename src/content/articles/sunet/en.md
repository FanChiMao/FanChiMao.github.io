---
title: 'SUNet Explained: a Swin Transformer UNet for Image Denoising'
description: 'SUNet is the image denoiser I published at ISCAS 2022. This article explains it in plain words: the motivation, how it combines the Swin Transformer with a UNet, the dual up-sample designed against checkerboard artifacts, and the training and results.'
date: '2026-12-14'
topic: 'denoising'
tags: ['Image Denoising', 'Swin Transformer', 'UNet', 'Paper']
cover: ./images/cover.png
coverAlt: 'Overall architecture of SUNet: a noisy image goes through a 3×3 convolution, Swin Transformer blocks, patch merging and dual up-sample, and comes out clean'
lab: 'denoise/sunet-awgn'
links:
  paper: 'https://ieeexplore.ieee.org/document/9937486'
  arxiv: 'https://arxiv.org/abs/2202.14009'
  code: 'https://github.com/FanChiMao/SUNet'
  video: 'https://youtu.be/XQsFxGaDTGk'
  slides: 'https://docs.google.com/presentation/d/1IEQ7OMPTLgxwpjmRmXZmleAHInwsCdhY/edit?usp=sharing'
---

SUNet is an image denoising model I published at **ISCAS 2022** during my master's at National Chung Hsing University, with Tsung-Jung Liu and Kuan-Hsien Liu. This article goes through the motivation, the design and the results, in plainer words than the paper.

## What image denoising solves

Noise in digital images comes from the sensor, analogue amplification, compression and more. The most common setting in research is **additive white Gaussian noise** (AWGN):

$$
Y = X + N, \qquad N \sim \mathcal{N}(0,\, \sigma^2)
$$

$X$ is the clean image, $Y$ the noisy one we get, and a larger $\sigma$ means stronger noise. A denoiser estimates $X$ from $Y$. It is an ill-posed problem: one noisy image matches countless clean ones, so the model has to learn from data what natural images look like.

Since DnCNN in 2017, the field had been dominated by convolutional neural networks (CNNs). Then in 2021 the Swin Transformer beat CNNs at classification, detection and segmentation, and I wanted to answer a simple question: **does it work for low-level tasks like image restoration too?** [Paper §I](https://arxiv.org/html/2202.14009#S1)

## Why the Swin Transformer

A plain Vision Transformer lets every patch attend to every other patch, so the cost grows with the square of the image area. Denoising works on high-resolution images, and that is too expensive.

The Swin Transformer keeps attention inside **fixed-size windows** (W-MSA), so the cost grows linearly with the area; the next layer **shifts the windows by half a window** (SW-MSA) so neighbouring windows exchange information. The two alternate in pairs.

![Swin Transformer Layer: LayerNorm, W-MSA or SW-MSA, MLP and residual connections](./images/swin-layer.png)

*Swin Transformer layers come in pairs: regular windows first (W-MSA), then shifted windows (SW-MSA).*

Unlike a convolution's fixed receptive field, window attention decides from the content which pixels to look at. That is exactly what denoising needs: average widely over flat areas, and be careful around edges and textures. [Paper §II-C](https://arxiv.org/html/2202.14009#S2.SS3) · [Paper §III-B](https://arxiv.org/html/2202.14009#S3.SS2)

## The SUNet architecture

SUNet replaces the convolution blocks of a UNet with Swin Transformer blocks. The network has three parts:

![Overall architecture of SUNet](./images/architecture.png)

*The overall architecture. Blue arrows are patch merging (down-sampling), red arrows the dual up-sample, yellow the skip connections.*

1. **Shallow feature extraction**: one 3×3 convolution turns the RGB image into 96 feature channels, catching low-frequency information such as colour and texture.
2. **UNet feature extraction**: the encoder extracts features with Swin Transformer blocks and down-samples with patch merging (concatenating each 2×2 group of neighbouring patches, then a linear layer sets the channel count); the decoder up-samples with the dual up-sample and receives the encoder's features of the same level through skip connections.
3. **Reconstruction**: a final 3×3 convolution turns the features back into an RGB image.

The training configuration (`training.yaml`): 256×256 inputs, patch size 4, window size 8, embedding dimension 96, and in each Swin Transformer block 8 Swin Transformer layers with 8 attention heads. [Paper §III-A](https://arxiv.org/html/2202.14009#S3.SS1) · [SUNet code](https://github.com/FanChiMao/SUNet/blob/main/model/SUNet_detail.py#L566)

### Dual up-sample: why not a transposed convolution

Swin-UNet, which we built on, up-samples with patch expanding, which works like a transposed convolution. Transposed convolutions easily produce **checkerboard artifacts**: output pixels are covered an uneven number of times, and a regular grid pattern appears in smooth areas. A classifier does not care, but a denoiser's output is the image itself, and the pattern is plain to see.

So I designed the **dual up-sample**: two up-sampling paths at once, then a fusion.

![The dual up-sample module: conv, PReLU, bilinear, conv on top; conv, PReLU, PixelShuffle, conv below; concatenated and fused by a convolution](./images/dual-upsample.png)

*Dual up-sample. Bilinear interpolation is smooth but soft; PixelShuffle keeps detail but can leave regular artifacts. The two complement each other.*

- **Bilinear interpolation**: no checkerboard, but a smoother result.
- **PixelShuffle** (sub-pixel convolution): rearranges channels into spatial resolution; learnable, and it keeps detail.

The two outputs are concatenated and fused by a 1×1 convolution. Here is the ×2 case (simplified from the repository, without the conversion between tokens and images): [Paper §III-C](https://arxiv.org/html/2202.14009#S3.SS3) · [UpSample code](https://github.com/FanChiMao/SUNet/blob/main/model/SUNet_detail.py#L335)

```python
class UpSample(nn.Module):
    def __init__(self, in_channels, scale_factor=2):
        super().__init__()
        # Path 1: PixelShuffle
        self.up_p = nn.Sequential(
            nn.Conv2d(in_channels, 2 * in_channels, 1, bias=False),
            nn.PReLU(),
            nn.PixelShuffle(scale_factor),
            nn.Conv2d(in_channels // 2, in_channels // 2, 1, bias=False))
        # Path 2: bilinear interpolation
        self.up_b = nn.Sequential(
            nn.Conv2d(in_channels, in_channels, 1),
            nn.PReLU(),
            nn.Upsample(scale_factor=scale_factor, mode='bilinear', align_corners=False),
            nn.Conv2d(in_channels, in_channels // 2, 1, bias=False))
        # Concatenate, then fuse with a 1x1 convolution
        self.conv = nn.Conv2d(in_channels, in_channels // 2, 1, bias=False)

    def forward(self, x):            # x: B x C x H x W
        x_p = self.up_p(x)           # B x C/2 x 2H x 2W
        x_b = self.up_b(x)           # B x C/2 x 2H x 2W
        return self.conv(torch.cat([x_p, x_b], dim=1))  # B x C/2 x 2H x 2W
```

## Training

- **Data**: the 800 training images of DIV2K (about 1920×1080 on average), with 100 random 256×256 patches cropped from each.
- **Noise**: every patch gets Gaussian noise with σ drawn at random between 5 and 50, so **one model handles every noise level** instead of one model per σ.
- **Loss**: L1 (per-pixel absolute error).
- **Optimisation**: Adam, with the learning rate warmed up and then decayed from 2×10⁻⁴ to 10⁻⁶ along a cosine.
- **Hardware**: the paper's experiments ran on a single GTX 1080 Ti with PyTorch 1.8.0, trained from scratch without any pre-trained weights. [Paper §IV-B](https://arxiv.org/html/2202.14009#S4.SS2) · [training.yaml](https://github.com/FanChiMao/SUNet/blob/main/training.yaml)

## Results

The test sets are CBSD68 (68 colour images) and Kodak24 (24 images), at σ = 10, 30 and 50. The tables give PSNR (dB) / SSIM, from Table I of the paper: [Paper Table I](https://arxiv.org/html/2202.14009#S3.T1)

**CBSD68**

| Method | σ = 10 | σ = 30 | σ = 50 |
|---|---|---|---|
| DnCNN | 36.12 / 0.951 | 30.32 / 0.861 | 27.92 / 0.788 |
| FFDNet | 36.14 / 0.954 | 30.31 / 0.860 | 27.96 / 0.788 |
| DHDN | 36.05 / 0.953 | 30.12 / 0.858 | 27.71 / 0.787 |
| RDUNet | 36.48 / 0.951 | 30.72 / 0.872 | 28.38 / 0.807 |
| **SUNet** | 35.94 / **0.958** | 30.28 / 0.870 | 27.85 / 0.799 |

**Kodak24**

| Method | σ = 10 | σ = 30 | σ = 50 |
|---|---|---|---|
| DnCNN | 36.58 / 0.945 | 31.28 / 0.858 | 28.94 / 0.792 |
| FFDNet | 36.80 / 0.946 | 31.39 / 0.860 | 29.10 / 0.795 |
| DHDN | 37.30 / 0.951 | 31.98 / 0.874 | 29.72 / 0.817 |
| RDUNet | 37.29 / 0.901 | 31.97 / 0.874 | 29.72 / 0.818 |
| **SUNet** | 36.79 / **0.953** | 31.82 / **0.899** | 29.54 / 0.810 |

**Size and cost** (256×256 colour images)

| Method | Parameters | FLOPs |
|---|---|---|
| DnCNN | 558K | 36G |
| FFDNet | 854K | 18G |
| DHDN | 168M | 1019G |
| RDUNet | 166M | 807G |
| **SUNet** | 99M | **30G** |

To be honest, SUNet does not win on PSNR across the board: the strongest models, RDUNet and DHDN, are about 0.2 to 0.6 dB higher. What I find most interesting about this work is two things:

1. **Very competitive SSIM**: the best at CBSD68 σ=10 and at Kodak24 σ=10 and σ=30. SSIM measures structural similarity and is closer to what people see than PSNR, so SUNet keeps edges and textures well.
2. **Far less computation**: SUNet needs only 30G FLOPs, about 3.7% of RDUNet and 3% of DHDN, and even less than DnCNN. The Swin Transformer works on down-sampled tokens, while those CNNs convolve at full resolution.

![Visual comparison at σ=50: SUNet has the highest PSNR, 27.55](./images/visual-comparison.png)

*One CBSD68 image at σ=50 (PSNR/SSIM computed on the crop). SUNet reaches 27.55 dB, the highest of all methods.*

## A limit: the fixed 256×256 input

The question I get most about SUNet is: "why only 256×256?"

It comes from how the Swin Transformer is implemented: the **attention masks** for shifted windows are computed in advance for the training resolution when the model is built. At another size they no longer fit. That is why the repository also has `demo_any_resolution.py`, which processes images of any size in overlapping sliding windows, without seams between them. [demo_any_resolution.py](https://github.com/FanChiMao/SUNet/blob/main/demo_any_resolution.py)

The other limit is size: 99M parameters is the largest in the comparison. Self-attention weights are not shared across space the way convolution kernels are, so every layer needs its own projections.
