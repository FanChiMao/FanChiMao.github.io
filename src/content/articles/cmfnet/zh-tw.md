---
title: 'CMFNet 論文解讀：用三種注意力做去雨滴、去霧和去模糊'
description: 'CMFNet 是一個在 ICIP 2023 發表的多分支影像修復模型。這篇從視網膜神經節細胞的啟發出發，拆解三種注意力、混合跳接，以及同一套架構在三種修復任務上的表現。'
date: '2026-12-14'
coAuthor: 'gpt'
topic: 'restoration'
tags: ['影像修復', '去雨滴', '注意力機制', '論文解讀']
cover: ./images/cover.png
coverAlt: 'CMFNet 架構圖，輸入影像經過通道、像素與空間注意力三條分支，再融合成修復影像'
lab: ['derain/cmfnet-deraindrop', 'dehaze/cmfnet-dehaze', 'deblur/cmfnet-deblur']
links:
  paper: 'https://ieeexplore.ieee.org/document/10222907'
  arxiv: 'https://arxiv.org/abs/2206.02748'
  code: 'https://github.com/FanChiMao/CMFNet'
  video: 'https://youtu.be/8UCxeuP2A_Q'
  slides: 'https://docs.google.com/presentation/d/1h4Y2CMxx7j6V72kWG5fD_S9Tzn1Vzguh/edit'
---

CMFNet（Compound Multi-branch Feature Fusion Network）是我和 Tsung-Jung Liu、Kuan-Hsien Liu 兩位老師一起開發的影像修復模型。**ICIP 2023 的會議版聚焦去雨滴**，較完整的 arXiv 預印本也收錄了去霧和去模糊的實驗。這篇從預印本的設計出發，看看三條分支各自看到了什麼，以及合在一起能改善哪些地方。 [ICIP 2023 會議發表](https://rc.signalprocessingsociety.org/conferences/icip-2023/spsicip23vid0137) · [arXiv 預印本](https://arxiv.org/html/2206.02748)

## 為什麼用同一套架構做三種修復

隔著沾雨的玻璃拍照，雨滴會折射、遮住局部背景。霧則會降低整體對比，甚至讓遠方景物只剩輪廓。動態模糊把曝光期間的畫面疊在一起，邊緣沿著移動方向被抹開。

這三種退化需要不同的線索。去雨滴時，局部位置和邊緣很重要。去霧時，大範圍的亮度與對比變化也值得參考。CMFNet 讓同一套網路同時保留這些線索，再針對各任務分別訓練權重。

## 從視網膜想到三種注意力

三條分支的設計取材自視網膜神經節細胞的平行訊號路徑。把模型的特徵寫成 `C × H × W`，可以用注意力遮罩的形狀來理解三條分支的分工。

| 生物視覺的啟發 | 分支 | 遮罩大小 | 權重怎麼用 |
| --- | --- | --- | --- |
| M-cells | 通道注意力（CA） | `C × 1 × 1` | 對空間做全域平均池化，每個通道分到一個權重 |
| P-cells | 像素注意力（PA） | `C × H × W` | 每個位置的每個通道都有自己的權重，保留最細的空間區分 |
| K-cells | 空間注意力（SA） | `1 × H × W` | 沿通道彙整資訊，每個位置的權重由所有通道共用 |

例如雨滴邊緣落在畫面右下角，空間注意力可以替那一區調整權重，像素注意力還能進一步挑出該位置的特定通道。通道注意力則看整張圖的統計，調整某類特徵的整體比重。這組對應提供的是網路設計的靈感。 [預印本 §3.2](https://arxiv.org/html/2206.02748#S3.SS2)

## CMFNet 的架構

![CMFNet 整體架構，三條 U-Net 分支各接 RAM，影像與特徵分別融合後重建](./images/architecture.png)

*CMFNet 整體架構。每條分支都看到同一張輸入影像，RAM 同時輸出 RGB 影像和特徵圖。圖取自預印本 Fig. 1。*

1. **三條 U-Net** 各用兩層 3×3 卷積和 PReLU 擷取淺層特徵，再經過三個尺度。每個尺度用三個對應的注意力區塊，解碼端透過同尺度的跳接接回細節。
2. **殘差注意力模組（RAM）** 從每條分支產生一張階段性的 RGB 影像，並用這張影像生成遮罩，調節要送到最終重建層的特徵。
3. **最終重建** 先把三張 RGB 影像交給混合跳接（MSC），同時把三組特徵沿通道串接。兩路各用 3×3 卷積投影成 RGB，最後相加得到修復結果。 [預印本 §3.1](https://arxiv.org/html/2206.02748#S3.SS1)

![單條 U-Net 分支的三尺度編碼器、解碼器和跳接](./images/branch.png)

*單條分支的 U-Net。三條分支共用這個架構設計，各自使用不同的注意力模組。圖取自預印本 Fig. 2。*

### Mixed Skip Connection 怎麼融合三張影像

![混合跳接將像素分支乘上 a，其餘兩條各乘上 (1−a)/2，再加總](./images/msc.png)

*混合跳接（MSC）。Sigmoid 將可學習參數轉成介於 0 和 1 的權重。圖取自預印本 Fig. 3。*

三張分支影像各有自己的觀察角度。MSC 讓像素分支拿到權重 `a`，把剩下的權重平分給通道和空間分支，三個權重加起來是 1。以下用 PyTorch 寫出這個融合步驟。

```python
import torch


def mixed_skip(channel_image, pixel_image, spatial_image, theta):
    pixel_weight = torch.sigmoid(theta)
    other_weight = (1 - pixel_weight) / 2
    return pixel_weight * pixel_image + other_weight * (channel_image + spatial_image)
```

`theta` 是一個透過反向傳播更新的純量。同一組訓練好的權重會把相同比例用在每張影像上。圖中依位置或通道變動的注意力，仍然由前面三條分支負責。

## 訓練方式

- **資料**。去雨滴使用 DeRainDrop。去霧用 I-Haze 與 O-Haze 訓練，在 Dense-Haze 測試。去模糊用 GoPro 訓練，同一組去模糊權重也在 HIDE 測試。
- **設定**。預印本的實驗設定是基礎通道數 96、256×256 裁切、batch size 2，採用隨機翻轉與旋轉。以 Adam 從頭訓練，學習率由 2×10⁻⁴ 以 cosine annealing 降到 10⁻⁶。公開 repo 也列出各任務的訓練設定。 [預印本 §4.1-4.2](https://arxiv.org/html/2206.02748#S4) · [GitHub 訓練設定](https://github.com/FanChiMao/CMFNet#train)

### 把 PSNR、SSIM 和邊緣放進損失函數

逐像素的 L1 或 L2 容易把多種可能的細節平均掉。這裡用 **PS loss** 同時考量畫素誤差與局部結構，再用邊緣損失對照修復結果與參考影像的拉普拉斯響應。

$$
\begin{aligned}
\mathcal{L}_{\mathrm{PS}} &= \frac{1 - \mathrm{SSIM}(X, Y)}{\mathrm{PSNR}(X, Y) + 0.005} \\[0.4em]
\mathcal{L}_{\mathrm{edge}} &= \sqrt{\lVert \Delta X - \Delta Y \rVert^2 + \varepsilon^2}, \quad \varepsilon = 10^{-3} \\[0.4em]
\mathcal{L}_{\mathrm{total}} &= \mathcal{L}_{\mathrm{PS}} + 0.05\,\mathcal{L}_{\mathrm{edge}}
\end{aligned}
$$

PSNR 和 SSIM 都是越高越好。對正的分母來說，提高 SSIM 會讓分子變小，提高 PSNR 會讓分母變大，兩者都朝降低損失的方向走。 [預印本 §3.4](https://arxiv.org/html/2206.02748#S3.SS4)

## 實驗結果

下表節錄 **arXiv 預印本 Table 1-3**，格式是 PSNR（dB）/ SSIM。去雨滴的分數以 DeRainDrop testA 的 Y 亮度通道計算。 [預印本 §4.3-4.5](https://arxiv.org/html/2206.02748#S4.SS3)

| 任務 | 測試集 | CMFNet | 對照方法 |
| --- | --- | --- | --- |
| 去雨滴 | DeRainDrop testA | 31.49 / **0.933** | DeRaindrop 31.57 / 0.902 |
| 去霧 | Dense-Haze | 14.46 / **0.533** | AECR-Net 15.80 / 0.466 |
| 動態去模糊 | GoPro | 30.54 / 0.913 | MPRNet 32.66 / 0.959 |
| 動態去模糊 | HIDE | 28.23 / 0.882 | MPRNet 30.96 / 0.939 |

去雨滴和去霧的 SSIM 都是各自表中的最高分。去模糊的差距比較大，在 GoPro 和 HIDE 上分別低 MPRNet 2.12 dB 和 2.73 dB。

![DeRainDrop 測試影像的去雨滴比較，包含帶有雨滴的輸入、其他方法、CMFNet 與參考影像](./images/visual-comparison.png)

*DeRainDrop testB 的視覺比較。可以沿著背景的輪廓，觀察雨滴遮住的區域被補回多少。圖取自預印本 Fig. 6。*

### 消融實驗：融合有多少幫助

預印本 Table 4 用 GoPro 做短訓練，採 128×128 裁切、2×10⁴ 次迭代。這組分數用來觀察模組差異。

| 設定 | PSNR | SSIM |
| --- | --- | --- |
| 單分支 PA + L1 | 28.63 | 0.868 |
| 三分支 + L1 | 28.88 | 0.873 |
| 三分支 + PS loss | 28.90 | 0.881 |
| 三分支 + PS loss + 等權重跳接（ASC） | 29.08 | 0.886 |
| 三分支 + PS loss + 混合跳接（MSC） | **29.16** | **0.887** |

從最強的單分支 PA 加到三條分支，在 L1 設定下增加了 0.25 dB。換成 PS loss 後，SSIM 增加 0.008。MSC 比等權重跳接再多 0.08 dB，這是可學習權重在該去模糊設定下帶來的提升。 [預印本 §4.6](https://arxiv.org/html/2206.02748#S4.SS6)

## 同一架構能泛用到哪裡

這組實驗驗證的是**架構可以跨任務使用**。三種退化仍各自需要訓練資料和權重，實驗也分別在對應的資料集評估。如果霧和雨滴同時出現在一張圖裡，表中的分數無法推估混合退化的修復效果。
