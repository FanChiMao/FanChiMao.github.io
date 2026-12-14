---
title: 'SUNet 論文解讀：把 Swin Transformer 放進 UNet 做影像去噪'
description: 'SUNet 是我在 ISCAS 2022 發表的影像去噪模型。這篇用白話介紹它的動機、Swin Transformer 與 UNet 的結合方式、為了避免棋盤格偽影設計的 Dual up-sample，以及訓練方法和實驗結果。'
date: '2026-12-14'
topic: 'denoising'
tags: ['影像去噪', 'Swin Transformer', 'UNet', '論文解讀']
cover: ./images/cover.png
coverAlt: 'SUNet 的整體架構圖：雜訊影像經過 3×3 卷積、多個 Swin Transformer Block、Patch Merging 與 Dual up-sample，輸出乾淨影像'
lab: 'denoise/sunet-awgn'
links:
  paper: 'https://ieeexplore.ieee.org/document/9937486'
  arxiv: 'https://arxiv.org/abs/2202.14009'
  code: 'https://github.com/FanChiMao/SUNet'
  video: 'https://youtu.be/XQsFxGaDTGk'
  slides: 'https://docs.google.com/presentation/d/1IEQ7OMPTLgxwpjmRmXZmleAHInwsCdhY/edit?usp=sharing'
---

SUNet 是我在中興大學讀碩士時，和 Tsung-Jung Liu、Kuan-Hsien Liu 兩位老師一起發表在 **ISCAS 2022** 的影像去噪模型。這篇用比論文更白話的方式，整理當時的動機、設計想法和實驗結果。

## 影像去噪在解什麼問題

數位影像的雜訊來自感光元件、類比訊號放大和壓縮等環節。研究上最常用的設定是**加成性白高斯雜訊**（AWGN）：

$$
Y = X + N, \qquad N \sim \mathcal{N}(0,\, \sigma^2)
$$

$X$ 是乾淨影像，$Y$ 是我們拿到的雜訊影像，$\sigma$ 越大雜訊越強。去噪模型要做的，就是從 $Y$ 估計出 $X$。這是一個 ill-posed 問題：同一張雜訊影像可能對應無數張乾淨影像，模型必須從大量資料中學到「自然影像應該長什麼樣子」。

2017 年的 DnCNN 之後，這個領域幾乎都是卷積神經網路（CNN）的天下。但 2021 年 Swin Transformer 在分類、偵測、分割等高階視覺任務上超越了 CNN，於是我想問一個很直接的問題：**它在影像修復這種低階任務上也行得通嗎？** [論文 §I](https://arxiv.org/html/2202.14009#S1)

## 為什麼選 Swin Transformer

一般的 Vision Transformer 會讓每個 patch 都和所有 patch 計算注意力，計算量隨影像面積平方成長。去噪需要處理高解析度影像，這個代價太高。

Swin Transformer 的做法是把注意力限制在**固定大小的視窗**裡（W-MSA），計算量變成和影像面積成正比；下一層再把視窗**錯開半個視窗**（SW-MSA），讓相鄰視窗之間也能交換資訊。兩層一組，交替堆疊。

![Swin Transformer Layer：LayerNorm、W-MSA 或 SW-MSA、MLP 與殘差連接](./images/swin-layer.png)

*Swin Transformer Layer。兩層一組：第一層用一般視窗（W-MSA），第二層用錯開的視窗（SW-MSA）。*

比起卷積固定大小的感受野，視窗注意力可以依內容決定要參考哪些像素，這正是去噪需要的：在平坦區域大範圍平均，在邊緣和紋理處則要很小心。 [論文 §II-C](https://arxiv.org/html/2202.14009#S2.SS3) · [論文 §III-B](https://arxiv.org/html/2202.14009#S3.SS2)

## SUNet 的架構

SUNet 把 UNet 裡的卷積區塊，換成 Swin Transformer Block。整個網路分成三個部分：

![SUNet 整體架構](./images/architecture.png)

*SUNet 的整體架構。藍色箭頭是 Patch Merging（下採樣），紅色箭頭是 Dual up-sample（上採樣），黃色是 skip connection。*

1. **淺層特徵擷取**：一層 3×3 卷積，把 RGB 影像轉成 96 個通道的特徵，先抓顏色、紋理這類低頻資訊。
2. **UNet 特徵擷取**：編碼器用 Swin Transformer Block 擷取特徵，用 Patch Merging 下採樣（把 2×2 相鄰的 patch 串接起來，再用線性層調整通道數）；解碼器用 Dual up-sample 上採樣，並透過 skip connection 接回編碼器同一層的特徵。
3. **重建**：最後一層 3×3 卷積，把特徵轉回 RGB 影像。

訓練時用的設定（`training.yaml`）：輸入 256×256、patch 大小 4、視窗大小 8、embedding 維度 96，每個 Swin Transformer Block 有 8 層 Swin Transformer Layer、8 個注意力頭。 [論文 §III-A](https://arxiv.org/html/2202.14009#S3.SS1) · [SUNet 實作](https://github.com/FanChiMao/SUNet/blob/main/model/SUNet_detail.py#L566)

### Dual up-sample：為什麼不用轉置卷積

我們參考的 Swin-UNet 用的是 patch expanding 來上採樣，效果相當於轉置卷積（transposed convolution）。轉置卷積很容易產生**棋盤格偽影**（checkerboard artifacts）：輸出像素被重疊覆蓋的次數不平均，在平滑區域會出現規律的格狀紋路。對分類任務來說這無關緊要，但去噪的輸出就是影像本身，這些紋路會直接被看到。

所以我設計了 **Dual up-sample**：同時走兩條上採樣路徑，再把結果融合。

![Dual up-sample 模組：上方是 conv、PReLU、Bilinear、conv；下方是 conv、PReLU、PixelShuffle、conv；兩者串接後再用卷積融合](./images/dual-upsample.png)

*Dual up-sample。雙線性插值的結果平滑但偏模糊，PixelShuffle 能保留細節但可能有規律性的瑕疵，兩者互補。*

- **雙線性插值**：不會有棋盤格，但結果偏平滑。
- **PixelShuffle**（子像素卷積）：把通道重新排列成空間解析度，可學習、保留細節。

兩條路徑的輸出串接後，用 1×1 卷積融合。以下是倍率為 2 時的程式碼（從原始碼簡化，拿掉了 token 和影像格式之間的轉換）： [論文 §III-C](https://arxiv.org/html/2202.14009#S3.SS3) · [UpSample 實作](https://github.com/FanChiMao/SUNet/blob/main/model/SUNet_detail.py#L335)

```python
class UpSample(nn.Module):
    def __init__(self, in_channels, scale_factor=2):
        super().__init__()
        # 路徑 1：PixelShuffle
        self.up_p = nn.Sequential(
            nn.Conv2d(in_channels, 2 * in_channels, 1, bias=False),
            nn.PReLU(),
            nn.PixelShuffle(scale_factor),
            nn.Conv2d(in_channels // 2, in_channels // 2, 1, bias=False))
        # 路徑 2：雙線性插值
        self.up_b = nn.Sequential(
            nn.Conv2d(in_channels, in_channels, 1),
            nn.PReLU(),
            nn.Upsample(scale_factor=scale_factor, mode='bilinear', align_corners=False),
            nn.Conv2d(in_channels, in_channels // 2, 1, bias=False))
        # 串接後用 1x1 卷積融合
        self.conv = nn.Conv2d(in_channels, in_channels // 2, 1, bias=False)

    def forward(self, x):            # x: B x C x H x W
        x_p = self.up_p(x)           # B x C/2 x 2H x 2W
        x_b = self.up_b(x)           # B x C/2 x 2H x 2W
        return self.conv(torch.cat([x_p, x_b], dim=1))  # B x C/2 x 2H x 2W
```

## 訓練方式

- **資料**：DIV2K 的 800 張訓練影像（平均約 1920×1080），每張隨機裁切 100 個 256×256 的 patch。
- **雜訊**：每個 patch 加上 σ 隨機介於 5 到 50 的高斯雜訊，所以**一個模型處理所有雜訊強度**，不用為每個 σ 各訓練一個。
- **損失函數**：L1 loss（逐像素的絕對誤差）。
- **最佳化**：Adam，學習率從 2×10⁻⁴ 經 warmup 後以 cosine 衰減到 10⁻⁶。
- **硬體**：論文實驗用單張 GTX 1080 Ti，PyTorch 1.8.0，從頭訓練、不用任何預訓練權重。 [論文 §IV-B](https://arxiv.org/html/2202.14009#S4.SS2) · [training.yaml](https://github.com/FanChiMao/SUNet/blob/main/training.yaml)

## 實驗結果

測試集是 CBSD68（68 張彩色影像）和 Kodak24（24 張），雜訊強度 σ = 10、30、50。下表是 PSNR（dB）/ SSIM，數字取自論文的 Table I： [論文 Table I](https://arxiv.org/html/2202.14009#S3.T1)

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

**模型大小與計算量**（256×256 彩色影像）

| 方法 | 參數量 | FLOPs |
|---|---|---|
| DnCNN | 558K | 36G |
| FFDNet | 854K | 18G |
| DHDN | 168M | 1019G |
| RDUNet | 166M | 807G |
| **SUNet** | 99M | **30G** |

老實說，SUNet 的 PSNR 並沒有全面勝出：最強的 RDUNet 和 DHDN 大約高 0.2 到 0.6 dB。我認為這篇真正有意思的地方在兩點：

1. **SSIM 很有競爭力**：在 CBSD68 σ=10、Kodak24 σ=10 和 σ=30 都是最高。SSIM 衡量結構相似度，比 PSNR 更接近人眼的感受，代表 SUNet 保留邊緣與紋理的能力不錯。
2. **計算量小很多**：SUNet 只需要 30G FLOPs，大約是 RDUNet 的 3.7%、DHDN 的 3%，甚至比 DnCNN 還少。原因是 Swin Transformer 在降採樣後的 token 上運算，而這些 CNN 在全解析度上做卷積。

![σ=50 的視覺比較：SUNet 的 PSNR 27.55 為最高](./images/visual-comparison.png)

*CBSD68 中一張影像在 σ=50 下的比較（PSNR/SSIM 以局部區塊計算）。SUNet 的 PSNR 為 27.55，是所有方法中最高的。*

## 限制：固定的 256×256 輸入

SUNet 最常被問到的問題是：「為什麼只能輸入 256×256？」

原因在 Swin Transformer 的實作：錯開視窗時需要的**注意力遮罩**（attention mask）是在建立模型時，依照訓練解析度預先算好的。換一個尺寸，遮罩就對不上了。所以 repo 裡另外提供了 `demo_any_resolution.py`，用重疊的滑動視窗切塊處理任意大小的影像，避免塊與塊之間出現接縫。 [demo_any_resolution.py](https://github.com/FanChiMao/SUNet/blob/main/demo_any_resolution.py)

另一個限制是參數量：99M 在比較表中是最大的。這是因為自注意力的權重不像卷積核那樣在空間上共用，每一層都需要自己的投影矩陣。
