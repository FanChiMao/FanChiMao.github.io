---
title: 'HWMNet explained: recovering details in low light with half wavelet attention'
description: 'HWMNet is a low-light image enhancement model from ICIP 2022. This article covers the M-Net+ backbone, why the wavelet transform acts on half the channels, and what the LOL and MIT-Adobe FiveK experiments show.'
date: '2026-12-14'
coAuthor: 'gpt'
topic: 'low-light'
tags: ['Low-Light Enhancement', 'Wavelet Transform', 'M-Net', 'Paper Explained']
cover: ./images/cover.png
coverAlt: 'Four-scale HWMNet architecture with half wavelet attention blocks and selective kernel feature fusion for reconstruction'
lab: 'brighten/hwmnet-lol'
links:
  paper: 'https://ieeexplore.ieee.org/document/9897503'
  arxiv: 'https://arxiv.org/abs/2203.01296'
  code: 'https://github.com/FanChiMao/HWMNet'
  video: 'https://youtu.be/docLJbxJkyA'
  slides: 'https://docs.google.com/presentation/d/1S9NA2iRXbMGQEcEupBIzcomO-fi4y0i7/edit'
---

HWMNet (Half Wavelet Attention M-Net) is a low-light enhancement model I published at **ICIP 2022** with Tsung-Jung Liu and Kuan-Hsien Liu. It builds on the same kind of multi-scale architecture as SRMNet and takes on a different restoration problem. When a photo is too dark, how can the model bring back both the brightness and the details? [HWMNet preprint](https://arxiv.org/abs/2203.01296)

## What low-light enhancement adds to brightening

Raise the exposure of a dark photo and you’ll see more detail in the shadows, along with more sensor noise. Apply the same gain everywhere and you may clip parts of the image that were already bright. Effective enhancement needs to account for both the overall exposure and the local details.

On a flat surface, sharp local changes are often worth suppressing. Around an edge or a texture, similar changes can carry useful detail. HWMNet moves some features into the wavelet domain so it can work directly with local changes in different directions.

## From M-Net to M-Net+

![HWMNet overview, showing bilinearly resized inputs at four scales and SKFF-based feature fusion](./images/architecture.png)

*The four scales of HWMNet. The left path supplies the image at several resolutions. Orange arrows show the half wavelet attention blocks, and the right path fuses the outputs. From Fig. 1 of the paper.*

M-Net adds multi-scale paths on either side of U-Net. **M-Net+** adapts this design to feed the encoder features at multiple resolutions and fuse them efficiently before reconstruction.

1. **The encoder trunk** downsamples with Pixel Unshuffle, moving each 2×2 patch into channels, then adjusts the channel count with a 1×1 convolution.
2. **The left path** progressively shrinks the input with bilinear interpolation. Each scale uses the same 3×3 convolution to extract 96 shallow feature channels and concatenates them with the trunk. Deeper layers get a direct view of the input at their own resolution.
3. **The decoder** upsamples trunk features with Pixel Shuffle and joins them with the encoder features at the same scale. All four scales are brought to the original resolution and fused with SKFF. A 3×3 convolution predicts the RGB residual to add to the input. [Paper §3.1-3.2](https://arxiv.org/pdf/2203.01296#page=2) · [Model implementation](https://github.com/FanChiMao/HWMNet/blob/main/model/HWMNet.py)

SKFF works the same way as in SRMNet. For each channel, it uses the features of the current image to estimate weights over the four scales. A softmax makes those four weights sum to 1, so the weighted result still uses just one output channel.

## Half Wavelet Attention Block

### What a single Haar wavelet transform does

The Haar discrete wavelet transform (DWT) adds and subtracts the values in each 2×2 patch in four ways. Let `a, b, c, d` be the top-left, top-right, bottom-left, and bottom-right values. The public implementation outputs these coefficients in this order. [Wavelet implementation](https://github.com/FanChiMao/HWMNet/blob/main/WT/transform.py)

$$
\begin{aligned}
\mathrm{LL} &= \tfrac{1}{2}(\phantom{-}a + b + c + d) && \text{low-frequency approximation} \\
\mathrm{HL} &= \tfrac{1}{2}(-a + b - c + d) && \text{left-right difference} \\
\mathrm{LH} &= \tfrac{1}{2}(-a - b + c + d) && \text{top-bottom difference} \\
\mathrm{HH} &= \tfrac{1}{2}(\phantom{-}a - b - c + d) && \text{diagonal variation}
\end{aligned}
$$

When all four values match, the three high-frequency coefficients are zero. When the right side is brighter than the left, HL responds. All four subbands together preserve the information in the original four values, which the inverse wavelet transform (IWT) can recover. This gives the network a way to work on coarse brightness and local variations separately.

### Why transform half the channels?

![The HWAB splits channels into an identity path and a wavelet path with DWT, dual attention, and IWT before merging](./images/hwab.png)

*The Half Wavelet Attention Block. Spatial and channel attention run in parallel in the wavelet domain, followed by an inverse transform and a merge with the identity path. From Fig. 2 of the paper.*

The input has shape `B × C × H × W`. The block splits it along the channel axis. One half stays in the spatial domain and the other goes through DWT. Four subbands per channel give the wavelet path shape `B × 2C × H/2 × W/2`. The split preserves a spatial-domain path and confines wavelet-domain processing to the other half.

The wavelet branch applies convolutions followed by **spatial attention** and **channel attention** in parallel. It concatenates their outputs, projects them with a 1×1 convolution, and adds back the initial wavelet coefficients. IWT returns that half to `B × C/2 × H × W`. The block then concatenates it with the identity half and adds a shortcut from the block input. Here’s the data flow in PyTorch. [Paper §3.3](https://arxiv.org/pdf/2203.01296#page=3) · [HWB implementation](https://github.com/FanChiMao/HWMNet/blob/main/model/HWMNet.py#L138)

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

High-frequency wavelet coefficients also respond to noise. The transform gives the model a way to represent local changes, and the training pairs teach it which changes to preserve.

## Training

- **LOL** provides 485 training and 15 test pairs of low-light and normally exposed images at 600×400. Each training image supplies ten random 256×256 patches.
- **MIT-Adobe FiveK** uses the edits of expert C as references, with 4,500 images for training and 500 for testing. The paper uses a separately trained checkpoint for each dataset.
- **Optimization** uses the Charbonnier loss, a smooth version of L1 with ε = 10⁻³. The paper uses 256×256 patches, a batch size of 2, and horizontal and vertical flips. Training starts from scratch on one GTX 1080 Ti with Adam and cosine annealing from 10⁻⁴ to 10⁻⁶. The public repo also lists dataset-specific settings. [Paper §4.1-4.2](https://arxiv.org/pdf/2203.01296#page=3) · [GitHub training settings](https://github.com/FanChiMao/HWMNet#train)

## Results

These are selected results from Tables 1-2 of the paper. Higher PSNR (dB) and SSIM are better, while lower LPIPS is better. The FiveK table reports PSNR and SSIM. [Paper §4.3](https://arxiv.org/pdf/2203.01296#page=4)

**LOL**

| Method | PSNR ↑ | SSIM ↑ | LPIPS ↓ |
| --- | --- | --- | --- |
| KinD++ | 21.30 | 0.82 | 0.16 |
| MIRNet | 24.14 | 0.83 | 0.13 |
| LLFlow | **25.19** | **0.93** | **0.11** |
| **HWMNet** | 24.24 | 0.85 | 0.12 |

**MIT-Adobe FiveK**

| Method | PSNR ↑ | SSIM ↑ |
| --- | --- | --- |
| DeepUPE | 23.04 | 0.893 |
| MIRNet | 23.73 | **0.925** |
| **HWMNet** | **24.44** | 0.914 |

HWMNet comes second on all three LOL metrics in the paper, with LLFlow ahead by 0.95 dB. For a 400×592 color image, HWMNet uses **0.92T FLOPs**, compared with 1.05T for LLFlow and 2.84T for MIRNet. On FiveK, HWMNet gains 0.71 dB over MIRNet and scores 0.011 lower in SSIM.

![LOL visual comparison with the low-light input, enhancement methods including HWMNet, and the normally exposed reference](./images/visual-comparison.png)

*An example from the LOL test set. Compare brightness, detail in the shadows, and color across the outputs. From Fig. 3 of the paper.*

## Applying the model to your own images

The four-scale network downsamples by two three times, and the deepest wavelet transform also needs even height and width. The public `demo.py` uses reflection padding to make both dimensions **multiples of 16**, then crops the result back to the original size. [Inference script](https://github.com/FanChiMao/HWMNet/blob/main/demo.py#L62)

LOL uses a normally exposed reference, while FiveK uses expert C’s edits. The scores measure how close each model gets to its corresponding references. On a different camera, or in near-black and noisy regions, the recoverable detail still depends on how much of the original signal was captured.
