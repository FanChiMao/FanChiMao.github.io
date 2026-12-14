---
title: 'HWMNet 論文解讀：用半小波注意力把暗處的細節帶回來'
description: 'HWMNet 是一個在 ICIP 2022 發表的低光影像增強模型。這篇介紹 M-Net+ 的多尺度設計、為什麼只對一半通道做小波轉換，以及在 LOL 和 MIT-Adobe FiveK 上的實驗結果。'
date: '2026-12-14'
coAuthor: 'gpt'
topic: 'low-light'
tags: ['低光影像增強', '小波轉換', 'M-Net', '論文解讀']
cover: ./images/cover.png
coverAlt: 'HWMNet 的四層 M-Net+ 架構圖，各尺度使用半小波注意力區塊，最後以 SKFF 融合重建'
lab: 'brighten/hwmnet-lol'
links:
  paper: 'https://ieeexplore.ieee.org/document/9897503'
  arxiv: 'https://arxiv.org/abs/2203.01296'
  code: 'https://github.com/FanChiMao/HWMNet'
  video: 'https://youtu.be/docLJbxJkyA'
  slides: 'https://docs.google.com/presentation/d/1S9NA2iRXbMGQEcEupBIzcomO-fi4y0i7/edit'
---

HWMNet（Half Wavelet Attention M-Net）是我和 Tsung-Jung Liu、Kuan-Hsien Liu 兩位老師一起發表在 **ICIP 2022** 的低光影像增強模型。它和 SRMNet 一樣採用多尺度架構，處理的是另一個影像修復問題。當一張照片太暗時，模型要怎麼把亮度和細節一起拉回來？ [HWMNet 預印本](https://arxiv.org/abs/2203.01296)

## 低光增強比調亮多了什麼

把照片的亮度拉高，原本躲在陰影裡的紋理會變清楚，感光元件的雜訊也會一起變明顯。整張照片如果套同一個增益，原本就亮的區域還可能過曝。理想的增強需要同時看整體明暗和局部細節。

在平坦區域，劇烈的局部變化往往值得抑制。在輪廓或紋理附近，類似的變化可能正是需要留下的訊號。HWMNet 把部分特徵轉進小波域，以便直接處理不同方向的局部變化。

## 從 M-Net 到 M-Net+

![HWMNet 整體架構，左側以雙線性縮放提供四個尺度的輸入，右側用 SKFF 融合特徵](./images/architecture.png)

*HWMNet 的四尺度架構。左側是原始影像的多尺度輸入，橘色箭頭是半小波注意力區塊，右側是多尺度融合。圖取自論文 Fig. 1。*

M-Net 在 U-Net 兩側加了額外的多尺度路徑。**M-Net+** 沿用這套做法，讓不同解析度的特徵進入編碼器，再於重建前融合。

1. **編碼器主幹**用 Pixel Unshuffle 下採樣，把每個 2×2 區塊的值搬到通道維度，再用 1×1 卷積調整通道數。
2. **左側路徑**用雙線性內插把原圖逐次縮小，各尺度共用一個 3×3 卷積來擷取 96 通道的淺層特徵，再與主幹特徵串接。深層因此能直接看到縮小版的原圖。
3. **解碼器**用 Pixel Shuffle 放大主幹特徵，接回編碼器的同尺度特徵。四個尺度的輸出最後對齊到原始解析度，由 SKFF 逐通道做加權融合，再以 3×3 卷積預測要加回原圖的 RGB 殘差。 [論文 §3.1-3.2](https://arxiv.org/pdf/2203.01296#page=2) · [模型實作](https://github.com/FanChiMao/HWMNet/blob/main/model/HWMNet.py)

這裡的 SKFF 和 SRMNet 用的是同一個思路。以某個通道為例，SKFF 會從當張影像的特徵估計四個尺度的權重，經 softmax 後加起來等於 1。融合完成後，每個通道仍然只佔一個通道。

## Half Wavelet Attention Block

### 一次 Haar 小波轉換做了什麼

Haar 離散小波轉換（DWT）對每個 2×2 區塊做四組加減。假設左上、右上、左下、右下依序是 `a, b, c, d`，公開實作的順序如下。 [小波轉換實作](https://github.com/FanChiMao/HWMNet/blob/main/WT/transform.py)

$$
\begin{aligned}
\mathrm{LL} &= \tfrac{1}{2}(\phantom{-}a + b + c + d) && \text{低頻近似} \\
\mathrm{HL} &= \tfrac{1}{2}(-a + b - c + d) && \text{左右差異} \\
\mathrm{LH} &= \tfrac{1}{2}(-a - b + c + d) && \text{上下差異} \\
\mathrm{HH} &= \tfrac{1}{2}(\phantom{-}a - b - c + d) && \text{對角變化}
\end{aligned}
$$

2×2 區塊裡如果四個值都一樣，三組高頻係數都是零，資訊集中在 LL。如果右邊比左邊亮，HL 就會有反應。四個子頻帶合在一起保留原來的四個值所含的資訊，可以用反小波轉換（IWT）還原。這也給模型一個把低頻亮度和局部變化分開處理的方式。

### 為什麼只轉換一半通道

![HWAB 將通道分成直通和小波兩路，小波路徑經過 DWT、雙注意力與 IWT 後再合併](./images/hwab.png)

*半小波注意力區塊。小波域中的通道注意力和空間注意力平行計算，轉回空間域後才與直通路徑融合。圖取自論文 Fig. 2。*

輸入形狀是 `B × C × H × W`。區塊會沿通道將特徵分成兩半，一路保留原本的空間域特徵，另一路做 DWT。每個通道產生四個子頻帶，所以小波路徑的形狀變成 `B × 2C × H/2 × W/2`。這樣可以讓部分通道保留原來的表徵，同時把小波域的運算集中在另一部分。

小波路徑先做卷積，再分別做**空間注意力**與**通道注意力**。兩路結果串接、用 1×1 卷積融合並加回原始小波係數。IWT 把它轉回 `B × C/2 × H × W`，接著與直通的另一半串接，再加上整個區塊的殘差。以下是保留資料流的 PyTorch 摘要。 [論文 §3.3](https://arxiv.org/pdf/2203.01296#page=3) · [HWB 實作](https://github.com/FanChiMao/HWMNet/blob/main/model/HWMNet.py#L138)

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

小波高頻也會對雜訊有反應。DWT 提供一組更容易描述局部變化的特徵，最後該保留哪些變化，仍然要靠網路從訓練資料學出來。

## 訓練方式

- **LOL** 有 485 對低光／正常曝光的訓練影像和 15 對測試影像，原始尺寸是 600×400。每張訓練影像隨機裁 10 個 256×256 的 patch。
- **MIT-Adobe FiveK** 以攝影專家 C 的編修結果作為參考，使用 4,500 張訓練、500 張測試。兩個資料集各自訓練權重。
- **最佳化**用 Charbonnier loss（平滑版的 L1，ε = 10⁻³）。論文使用 256×256 的 patch、batch size 2，做水平與垂直翻轉。Adam 的學習率由 10⁻⁴ 以 cosine annealing 降到 10⁻⁶，並以單張 GTX 1080 Ti 從頭訓練。公開 repo 另有各資料集的訓練設定。 [論文 §4.1-4.2](https://arxiv.org/pdf/2203.01296#page=3) · [GitHub 訓練設定](https://github.com/FanChiMao/HWMNet#train)

## 實驗結果

下表節錄論文 Table 1-2。PSNR（dB）和 SSIM 越高越好，LPIPS 越低越好。FiveK 的比較表只列 PSNR 和 SSIM。 [論文 §4.3](https://arxiv.org/pdf/2203.01296#page=4)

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

LOL 的三項指標在論文表格裡都排第二，LLFlow 的 PSNR 高 0.95 dB。在 400×592 的彩色輸入上，HWMNet 的運算量是 **0.92T FLOPs**，低於 LLFlow 的 1.05T 和 MIRNet 的 2.84T。FiveK 上，HWMNet 比 MIRNet 高 0.71 dB，SSIM 則低 0.011。

![LOL 視覺比較，包含低光輸入、各增強方法、HWMNet 和正常曝光的參考影像](./images/visual-comparison.png)

*LOL 測試集的視覺比較。這個例子可以分開看亮度、陰影裡的細節，以及各方法的色彩還原。圖取自論文 Fig. 3。*

## 實際使用時會遇到什麼

四層架構有三次二倍下採樣，最深一層的小波轉換還需要偶數的高和寬。所以公開的 `demo.py` 先用鏡射補齊，把輸入高寬補到 **16 的倍數**，推論後再裁回原尺寸。 [推論程式](https://github.com/FanChiMao/HWMNet/blob/main/demo.py#L62)

LOL 的參考是正常曝光，FiveK 則是專家 C 的編修風格。兩組分數描述的是模型各自接近參考影像的程度，遇到不同相機的色彩處理、極暗噪點或全黑區域時，能恢復的細節仍取決於輸入裡留下的訊號。
