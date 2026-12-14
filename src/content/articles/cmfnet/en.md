---
title: 'CMFNet explained: three kinds of attention for raindrop removal, dehazing, and deblurring'
description: 'CMFNet is a multi-branch image restoration model from ICIP 2023. This article explains the retinal inspiration, how three kinds of attention work together, and how the same architecture performs across three restoration tasks.'
date: '2026-12-14'
coAuthor: 'gpt'
topic: 'restoration'
tags: ['Image Restoration', 'Raindrop Removal', 'Attention', 'Paper Explained']
cover: ./images/cover.png
coverAlt: 'CMFNet architecture, with channel, pixel, and spatial attention branches feeding a shared reconstruction stage'
lab: ['derain/cmfnet-deraindrop', 'dehaze/cmfnet-dehaze', 'deblur/cmfnet-deblur']
links:
  paper: 'https://ieeexplore.ieee.org/document/10222907'
  arxiv: 'https://arxiv.org/abs/2206.02748'
  code: 'https://github.com/FanChiMao/CMFNet'
  video: 'https://youtu.be/8UCxeuP2A_Q'
  slides: 'https://docs.google.com/presentation/d/1h4Y2CMxx7j6V72kWG5fD_S9Tzn1Vzguh/edit'
---

I developed CMFNet (Compound Multi-branch Feature Fusion Network) with Tsung-Jung Liu and Kuan-Hsien Liu. The **ICIP 2023 conference paper focuses on raindrop removal**. The longer arXiv preprint also reports dehazing and deblurring experiments. The preprint shows what each branch looks at and how combining them affects restoration quality. [ICIP 2023 presentation](https://rc.signalprocessingsociety.org/conferences/icip-2023/spsicip23vid0137) · [arXiv preprint](https://arxiv.org/html/2206.02748)

## Why use one architecture for three tasks?

When you take a photo through wet glass, droplets refract light and obscure parts of the background. Haze reduces contrast across the scene, sometimes leaving distant objects as outlines. Motion blur accumulates the scene over an exposure and smears edges in the direction of movement.

These degradations call for different cues. Local edges and positions matter for raindrop removal. Larger changes in brightness and contrast matter for dehazing. CMFNet uses the same network design to capture these different cues, with weights trained separately for each task.

## From the retina to three kinds of attention

The parallel pathways of retinal ganglion cells inspired the design. For a feature map shaped `C × H × W`, the shape of each attention mask shows what that branch can emphasize.

| Retinal inspiration | Branch | Mask shape | How the weights are applied |
| --- | --- | --- | --- |
| M-cells | Channel attention (CA) | `C × 1 × 1` | Global average pooling over space gives each channel one weight |
| P-cells | Pixel attention (PA) | `C × H × W` | Every channel at every location has its own weight |
| K-cells | Spatial attention (SA) | `1 × H × W` | Pooling across channels gives each location a weight shared by all channels |

Suppose a droplet lands near the bottom right of the frame. Spatial attention can adjust the weight of that area. Pixel attention can also pick out particular channels at that location. Channel attention uses statistics from across the frame to adjust how much an entire feature channel contributes. The retinal analogy guided the design of the three paths. [Preprint §3.2](https://arxiv.org/html/2206.02748#S3.SS2)

## The CMFNet architecture

![CMFNet overview showing three U-Nets, residual attention modules, and separate image and feature fusion paths](./images/architecture.png)

*Each branch sees the same degraded image. Its residual attention module (RAM) returns both an RGB image and a feature map. From Fig. 1 of the preprint.*

1. **Three U-Nets** each start with two 3×3 convolutions and PReLU, followed by three scales. Each scale uses three attention blocks of the branch’s type, and decoder skip connections bring back features at the corresponding resolution.
2. **The Residual Attention Module (RAM)** produces an intermediate RGB image for each branch and uses it to generate a mask that gates the branch features before reconstruction.
3. **Reconstruction** sends the three RGB images to the Mixed Skip Connection (MSC) and concatenates the three feature maps along the channel axis. A 3×3 convolution projects each of the two paths to RGB, and their outputs are added. [Preprint §3.1](https://arxiv.org/html/2206.02748#S3.SS1)

![A single U-Net branch, showing three encoder and decoder scales and their skip connections](./images/branch.png)

*The U-Net design is shared across branches. Each branch uses a different kind of attention. From Fig. 2 of the preprint.*

### How the Mixed Skip Connection works

![The Mixed Skip Connection weights the pixel branch by a and the other two branches by (1−a)/2 each before summing](./images/msc.png)

*The MSC uses a sigmoid to turn a learned parameter into a weight between 0 and 1. From Fig. 3 of the preprint.*

The pixel branch receives a weight of `a`. Channel and spatial each receive half of the remaining weight, so the three coefficients sum to 1. Here is the fusion step in PyTorch.

```python
import torch


def mixed_skip(channel_image, pixel_image, spatial_image, theta):
    pixel_weight = torch.sigmoid(theta)
    other_weight = (1 - pixel_weight) / 2
    return pixel_weight * pixel_image + other_weight * (channel_image + spatial_image)
```

`theta` is a scalar learned by backpropagation. A trained checkpoint applies the same mixture to every image. The attention inside each branch still varies by location, channel, or both.

## Training

- **Data.** Raindrop removal uses DeRainDrop. The dehazing model trains on I-Haze and O-Haze and is tested on Dense-Haze. The deblurring model trains on GoPro and is also evaluated on HIDE with the same weights.
- **Setup.** The preprint uses a base width of 96 channels, 256×256 crops, a batch size of 2, and random flips and rotations. The models train from scratch with Adam and cosine annealing from 2×10⁻⁴ to 10⁻⁶. The public repo also lists the settings for each task. [Preprint §4.1-4.2](https://arxiv.org/html/2206.02748#S4) · [GitHub training settings](https://github.com/FanChiMao/CMFNet#train)

### Training for PSNR, SSIM, and edges

Pixelwise L1 or L2 can average plausible details into a smooth result. **PS loss** combines a measure of pixel error with a measure of local structure. An edge term compares the Laplacian responses of the restored and reference images.

$$
\begin{aligned}
\mathcal{L}_{\mathrm{PS}} &= \frac{1 - \mathrm{SSIM}(X, Y)}{\mathrm{PSNR}(X, Y) + 0.005} \\[0.4em]
\mathcal{L}_{\mathrm{edge}} &= \sqrt{\lVert \Delta X - \Delta Y \rVert^2 + \varepsilon^2}, \quad \varepsilon = 10^{-3} \\[0.4em]
\mathcal{L}_{\mathrm{total}} &= \mathcal{L}_{\mathrm{PS}} + 0.05\,\mathcal{L}_{\mathrm{edge}}
\end{aligned}
$$

Higher SSIM shrinks the numerator and higher PSNR grows the denominator. With a positive denominator, both changes lower the loss. [Preprint §3.4](https://arxiv.org/html/2206.02748#S3.SS4)

## Results

These are selected PSNR (dB) / SSIM results from **Tables 1-3 of the arXiv preprint**. Raindrop removal is scored on the Y luminance channel of DeRainDrop testA. [Preprint §4.3-4.5](https://arxiv.org/html/2206.02748#S4.SS3)

| Task | Test set | CMFNet | Comparison |
| --- | --- | --- | --- |
| Raindrop removal | DeRainDrop testA | 31.49 / **0.933** | DeRaindrop 31.57 / 0.902 |
| Dehazing | Dense-Haze | 14.46 / **0.533** | AECR-Net 15.80 / 0.466 |
| Motion deblurring | GoPro | 30.54 / 0.913 | MPRNet 32.66 / 0.959 |
| Motion deblurring | HIDE | 28.23 / 0.882 | MPRNet 30.96 / 0.939 |

Raindrop removal and dehazing have the highest SSIM in their respective preprint tables. The gap is wider for deblurring, where CMFNet trails MPRNet by 2.12 dB on GoPro and 2.73 dB on HIDE.

![DeRainDrop comparison showing inputs with droplets on glass, other methods, CMFNet, and the reference](./images/visual-comparison.png)

*DeRainDrop testB examples. Follow the edges in the background to see how much each method recovers under the droplets. From Fig. 6 of the preprint.*

### How much does fusion help?

Table 4 of the preprint uses a short GoPro training run with 128×128 crops and 2×10⁴ iterations to compare the components.

| Setup | PSNR | SSIM |
| --- | --- | --- |
| Single PA branch + L1 | 28.63 | 0.868 |
| Three branches + L1 | 28.88 | 0.873 |
| Three branches + PS loss | 28.90 | 0.881 |
| Three branches + PS loss + average skip connection (ASC) | 29.08 | 0.886 |
| Three branches + PS loss + mixed skip connection (MSC) | **29.16** | **0.887** |

Going from the strongest single branch (PA) to three branches adds 0.25 dB under L1. Switching to PS loss adds 0.008 SSIM. MSC adds a further 0.08 dB over the average skip connection in this deblurring setup. [Preprint §4.6](https://arxiv.org/html/2206.02748#S4.SS6)

## How far does the shared design generalize?

The experiments show that the **architecture can be reused across tasks**. Each degradation still has its own training data and weights, and the evaluation treats each task separately. For a photo containing both haze and droplets, the reported scores give no estimate of how well the model will handle the combination.
