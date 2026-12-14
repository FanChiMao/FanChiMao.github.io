---
title: 'SRMNet 論文解讀：用 M-Net 與選擇性殘差區塊做真實影像去噪'
description: 'SRMNet 是我在 EUSIPCO 2022 發表的真實影像去噪模型。這篇介紹它想解決的問題、從 U-Net 改良而來的 M-Net 架構、取代密集連接的 Selective Residual Block，以及在合成與真實雜訊資料集上的實驗結果。'
date: '2026-12-14'
topic: 'denoising'
tags: ['影像去噪', '真實雜訊', 'CNN', '論文解讀']
cover: ./images/cover.png
coverAlt: 'SRMNet 的整體架構圖：四層的 M-Net，每層有 Selective Residual Block，最後用 SKFF 融合多尺度特徵'
lab: 'denoise/srmnet-real'
links:
  paper: 'https://ieeexplore.ieee.org/document/9909521'
  arxiv: 'https://arxiv.org/abs/2203.01645'
  code: 'https://github.com/FanChiMao/SRMNet'
  video: 'https://youtu.be/uju2fSa44h4'
  slides: 'https://docs.google.com/presentation/d/1UCFud_-NsZs6pIxFCtFe3IevMjfifO_Q/edit?usp=sharing'
---

SRMNet（Selective Residual M-Net）是我在中興大學讀碩士時，和 Tsung-Jung Liu、Kuan-Hsien Liu 兩位老師一起發表在 **EUSIPCO 2022** 的影像去噪模型，也是我碩士論文的核心架構。這篇整理它的動機、設計想法和實驗結果。

## 真實雜訊比高斯雜訊難在哪

去噪研究最常用的設定是加成性白高斯雜訊（AWGN）：每個像素加上獨立、同分布的隨機值，強度只由一個 σ 決定。這很適合做實驗，但和相機實際拍出來的雜訊差很多。

手機在暗處拍照時，雜訊來自光子本身的隨機性（shot noise）、感光元件的熱雜訊和讀取雜訊，接著還要經過去馬賽克、白平衡、色調曲線和壓縮。結果是雜訊的強度會隨亮度變化、在色彩通道之間互相關聯，而且有空間上的結構。只用 AWGN 訓練的模型，遇到這種雜訊通常效果有限。

所以 SRMNet 是一個**盲去噪**（blind denoising）模型：測試時不需要知道雜訊強度，同一套架構分別用合成的高斯雜訊和真實的手機雜訊（SIDD 資料集）訓練。 [論文 §1](https://arxiv.org/html/2203.01645#S1)

## 動機：準確度與計算量的平衡

當時表現好的 CNN 去噪模型，很多都建立在 **Residual Dense Block（RDB）** 上，例如 DHDN、DIDN、RDUNet。RDB 把前面每一層的輸出都串接（concatenate）起來往後傳，特徵很豐富，代價是通道數一路變大，計算量也跟著膨脹：論文比較表中這幾個模型都在 800G 到 1500G FLOPs 之間（256×256 輸入）。 [論文 Table 1](https://arxiv.org/html/2203.01645#S4.T1)

而多疊幾層換來的分數提升往往很小。SRMNet 想回答的問題是：能不能保留這類架構的優點，但把計算量大幅降下來？做法有兩個：

1. 用 **M-Net** 取代單純的 U-Net，讓每一層都能直接看到不同解析度的原始輸入。
2. 用 **Selective Residual Block（SRB）** 取代 RDB，把「串接」換成「加權融合」。

## SRMNet 的架構

![SRMNet 整體架構](./images/architecture.png)

*SRMNet 的整體架構。橘色箭頭是 SR Block，綠色箭頭是 Pixel (Un)Shuffle，黑色細箭頭是雙線性縮放，最右邊的 SKFF 融合四個尺度的輸出。*

整體是一個四層的階層式架構，第一層的特徵通道數是 96：

- **編碼器**：每一層先經過 SRB 擷取特徵，再用 Pixel Unshuffle 把解析度減半。
- **M-Net 的「左腿」**：輸入影像同時用雙線性內插縮小成 1/2、1/4、1/8，各自經過一個共用權重的 3×3 卷積後，串接到對應層的特徵上。這樣較深的層除了上一層傳下來的特徵，也能直接看到該解析度的原始影像。
- **解碼器**：用 Pixel Shuffle 把解析度放大，和編碼器同一層的特徵串接後，再經過一個 SRB。
- **多尺度融合**：解碼器每一層的輸出都放大回原始解析度，最後用 **SKFF**（Selective Kernel Feature Fusion）融合四個尺度，經過 3×3 卷積後加回輸入影像，也就是模型學的是「雜訊殘差」。 [論文 §3.2](https://arxiv.org/html/2203.01645#S3.SS2) · [SRMNet 實作](https://github.com/FanChiMao/SRMNet/blob/main/SRMNet.py#L139)

### 從 M-Net 借來的想法

M-Net 最早是為醫學影像分割提出的，之後也被用在指紋影像去噪。它的特色是在 U-Net 的左右兩側多了兩條「腿」，把不同解析度的輸入直接接進每一層。

直接搬來做去噪有兩個問題，SRMNet 各做了一個改動：

1. **下採樣方式太單一**：原本的 M-Net 在 U-Net 主幹和兩側都用 2×2 max pooling。SRMNet 改成主幹用 Pixel Unshuffle、側邊用雙線性內插，讓串接在一起的兩種特徵來源更多樣。
2. **串接太多、太貴**：原本的 M-Net 在解碼端把高維特徵全部串接，淺層的通道數特別大，參數和計算量都很高，原作者只好靠縮小輸入尺寸和特徵維度來壓。SRMNet 在最後改用 SKFF 做加權融合，不需要把所有特徵疊在一起。 [論文 §3.1](https://arxiv.org/html/2203.01645#S3.SS1)

### Selective Residual Block

![Selective Residual Block：下方是三組 conv、ReLU、SKFF，加上 1×1 卷積的長距離殘差連接；上方放大的是 SKFF 的運作方式](./images/srb.png)

*Selective Residual Block。下方是整個區塊，上方放大的是 SKFF：兩個輸入相加、全域平均池化、產生兩組通道權重，經過 softmax 後各自加權再相加。*

SRB 是從 RDB 改來的。RDB 在每一層把「輸入」和「這一層的輸出」串接起來，通道數一層層變多；SRB 則是把這兩者交給 SKFF，讓模型自己決定每個通道要多信任哪一邊：

1. 把殘差特徵 f_r 和主幹特徵 f_m 相加，做全域平均池化，得到每個通道的統計值。
2. 經過一層卷積和 PReLU 壓縮，再分成兩支卷積，產生兩組通道權重 v1、v2。
3. 在兩組權重之間做 softmax，所以同一個通道的 v1 + v2 = 1。
4. 用權重分別乘上 f_r、f_m 後相加，得到輸出。

因為是相加而不是串接，**通道數維持不變**，後面的卷積不會越來越胖。三個這樣的子區塊之後，再接一個卷積，並加上一條帶 1×1 卷積的長距離殘差連接。 [論文 §3.3](https://arxiv.org/html/2203.01645#S3.SS3)

程式碼裡這個改動只有一行，原本 RDB 的寫法還留在註解裡： [DenseLayer 實作](https://github.com/FanChiMao/SRMNet/blob/main/SRMNet.py#L109)

```python
class DenseLayer(nn.Module):
    def __init__(self, in_channels, out_channels):
        super().__init__()
        self.conv = nn.Conv2d(in_channels, out_channels, kernel_size=3, padding=1)
        self.relu = nn.ReLU(inplace=True)
        self.sk = SKFF(out_channels, height=2, reduction=8)

    def forward(self, x):
        x1 = self.relu(self.conv(x))
        # output = torch.cat([x, x1], 1)   # RDB：串接，通道數變多
        return self.sk((x, x1))             # SRB：加權融合，通道數不變
```

### 用 Pixel (Un)Shuffle 縮放

![Pixel Unshuffle 與 Pixel Shuffle：上方把空間上的像素重新排到通道維度再用 1×1 卷積，下方是反向的過程](./images/resizing.png)

*縮放模組。上方是 Pixel Unshuffle（下採樣），下方是 Pixel Shuffle（上採樣），兩者後面都接一個 1×1 卷積調整通道數。*

Pixel Unshuffle 把每個 2×2 區塊的四個像素搬到通道維度，解析度減半但**不丟掉任何資訊**；Pixel Shuffle 則反過來。和 max pooling 或步長卷積相比，這樣的縮放不會在下採樣時直接捨棄像素。

論文裡也提到一個細節：較深的層裡，來自雙線性內插的特徵比例比 Pixel Unshuffle 的少，可能造成不平衡。這些特徵接著會經過 SRB，由其中的 SKFF 調高雙線性特徵的權重，把比例拉回平衡。 [論文 §3.4](https://arxiv.org/html/2203.01645#S3.SS4)

## 訓練方式

同一個架構分別訓練兩個模型：

- **高斯雜訊**：和 SUNet 相同的設定，使用 DIV2K 的 800 張訓練影像，每張隨機裁切 100 個 256×256 的 patch，加上 σ 介於 5 到 50 的隨機高斯雜訊。
- **真實雜訊**：使用 SIDD 資料集的 320 張高解析度影像（手機實拍的雜訊影像與對應的乾淨影像），同樣切成 256×256 的 patch。
- **損失函數**：Charbonnier loss，也就是平滑版的 L1，ε 設為 10⁻³。
- **最佳化**：Adam，學習率從 10⁻⁴ 經 3 個 epoch 的 warmup 後，以 cosine 衰減到 10⁻⁶，共 100 個 epoch。
- **硬體**：單張 GTX 1080 Ti，PyTorch 1.8.0，從頭訓練。 [論文 §4.1-4.2](https://arxiv.org/html/2203.01645#S4.SS1) · [training.yaml](https://github.com/FanChiMao/SRMNet/blob/main/training.yaml)

## 實驗結果

### 高斯雜訊

測試集是 CBSD68 和 Kodak24，表格是 PSNR（dB）/ SSIM，數字取自論文的 Table 1。這裡列出和 SRMNet 最接近的幾個模型： [論文 Table 1](https://arxiv.org/html/2203.01645#S4.T1)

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

**計算量**（256×256 彩色影像）

| 方法 | FLOPs |
| --- | --- |
| DnCNN | 36G |
| RDUNet | 807G |
| DHDN | 1019G |
| DIDN | 1121G |
| RDN | 1490G |
| **SRMNet** | **285G** |

幾個觀察：

- **PSNR 和最好的 RDB 類模型幾乎打平**，差距都在 0.03 dB 以內。
- **SSIM 在兩個資料集、三個雜訊強度都是最高**，代表結構和紋理保留得比較好。我認為這來自 M-Net 讓每一層都能直接看到原始影像的不同解析度。
- **計算量大約只有 RDUNet 的 35%、DIDN 的 25%**。在差不多的分數下，這是 SRMNet 最主要的優勢。

### 真實雜訊

SIDD 用 1280 個驗證 patch 測試；DND 則是用 SIDD 訓練好的模型直接去測，沒有用 DND 的資料訓練。數字取自論文 Table 2，標 ∗ 的方法使用了額外的訓練資料： [論文 Table 2](https://arxiv.org/html/2203.01645#S4.T2)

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

在 SIDD 上，SRMNet 和當時最好的 MIRNet 分數相同。速度上的差距更明顯（論文 Table 3，在 GTX 1080 Ti 上測量）： [論文 Table 3](https://arxiv.org/html/2203.01645#S4.T3)

| 方法 | SIDD PSNR | FLOPs | 推論時間 |
| --- | --- | --- | --- |
| MIRNet | 39.72 | 787G | 212.94 ms |
| MPRNet | 39.71 | 574G | 128.77 ms |
| **SRMNet** | **39.72** | **285G** | **71.29 ms** |

SRMNet 只用了 MIRNet 約 36% 的計算量，速度大約快 3 倍。

不過在 DND 上，SRMNet 的 39.44 dB 就落後 MIRNet、MPRNet 和幾個用了額外資料的方法。DND 是用不同的相機拍攝，SRMNet 只看過 SIDD 的手機雜訊，這個結果說明它對沒看過的相機，泛化能力還有進步空間。

### 視覺比較

![上排是 CBSD68 的高斯雜訊比較，SRMNet 為 28.39/0.874；下排是 SIDD 的真實雜訊比較，SRMNet 為 36.86/0.952](./images/visual-comparison.png)

*上排是 CBSD68 的高斯雜訊，下排是 SIDD 的真實雜訊（PSNR/SSIM 以局部區塊計算）。兩組比較中 SRMNet 的 PSNR 和 SSIM 都是最高。*

下排可以看到，只用高斯雜訊訓練的 DnCNN 面對真實雜訊幾乎沒有作用（20.76 dB），這正是真實雜訊需要另外處理的原因。 [論文 Fig. 4](https://arxiv.org/html/2203.01645#S4.F4)

## 和 SUNet 的關係

SRMNet 和 SUNet 是我在同一段時間做的兩個去噪模型，實驗設定（DIV2K、CBSD68、Kodak24）也相同，但方向不同：

- **SUNet** 嘗試把 Swin Transformer 放進 UNet，主要用高斯雜訊訓練，輸入大小固定為 256×256。
- **SRMNet** 是純卷積架構，重點放在效率和真實雜訊。因為只有卷積，輸入大小只要是 8 的倍數即可，不受固定尺寸限制。

如果你的照片是手機在暗處拍的，AI 實驗室裡用 SIDD 訓練的 SRMNet 通常會比 SUNet 更適合。
