---
title: 'SUNet 論文解説：Swin Transformer を UNet に組み込んだ画像ノイズ除去'
description: 'SUNet は ISCAS 2022 で発表した画像ノイズ除去モデルです。研究の動機、Swin Transformer と UNet の組み合わせ方、チェッカーボード状のアーティファクトを防ぐための Dual up-sample、学習方法と実験結果をわかりやすく紹介します。'
date: '2026-12-14'
topic: 'denoising'
tags: ['画像ノイズ除去', 'Swin Transformer', 'UNet', '論文解説']
cover: ./images/cover.png
coverAlt: 'SUNet の全体構成図：ノイズ画像が 3×3 畳み込み、Swin Transformer Block、Patch Merging、Dual up-sample を通り、きれいな画像として出力される'
lab: 'denoise/sunet-awgn'
links:
  paper: 'https://ieeexplore.ieee.org/document/9937486'
  arxiv: 'https://arxiv.org/abs/2202.14009'
  code: 'https://github.com/FanChiMao/SUNet'
  video: 'https://youtu.be/XQsFxGaDTGk'
  slides: 'https://docs.google.com/presentation/d/1IEQ7OMPTLgxwpjmRmXZmleAHInwsCdhY/edit?usp=sharing'
---

SUNet は、国立中興大学の修士課程在学中に Tsung-Jung Liu 先生、Kuan-Hsien Liu 先生と共に **ISCAS 2022** で発表した画像ノイズ除去モデルです。この記事では、研究の動機、設計の考え方、実験結果を、論文よりもわかりやすくまとめます。

## 画像ノイズ除去が解く問題

デジタル画像のノイズは、センサー、アナログ信号の増幅、圧縮などから生じます。研究で最もよく使われる設定は**加法性白色ガウスノイズ**（AWGN）です：

$$
Y = X + N, \qquad N \sim \mathcal{N}(0,\, \sigma^2)
$$

$X$ はきれいな画像、$Y$ は手元にあるノイズ画像で、$\sigma$ が大きいほどノイズは強くなります。ノイズ除去モデルは $Y$ から $X$ を推定します。これは ill-posed な問題です。1 枚のノイズ画像に対応するきれいな画像は無数にあるため、モデルは大量のデータから「自然な画像はどう見えるか」を学ぶ必要があります。

2017 年の DnCNN 以降、この分野はほぼ畳み込みニューラルネットワーク（CNN）の独壇場でした。しかし 2021 年、Swin Transformer が分類、検出、セグメンテーションといった高レベルの視覚タスクで CNN を上回りました。そこで私はシンプルな問いを立てました。**画像復元のような低レベルのタスクでも通用するのか？** [論文 §I](https://arxiv.org/html/2202.14009#S1)

## なぜ Swin Transformer なのか

通常の Vision Transformer は、すべてのパッチが他のすべてのパッチに注意を向けるため、計算量は画像の面積の 2 乗で増えます。高解像度の画像を扱うノイズ除去では、このコストは大きすぎます。

Swin Transformer は注意を**固定サイズのウィンドウ**の中に限定し（W-MSA）、計算量を画像の面積に比例させます。次の層では**ウィンドウを半分ずらし**（SW-MSA）、隣り合うウィンドウ同士でも情報をやり取りできるようにします。この 2 層を 1 組として交互に積み重ねます。

![Swin Transformer Layer：LayerNorm、W-MSA または SW-MSA、MLP と残差接続](./images/swin-layer.png)

*Swin Transformer Layer は 2 層で 1 組です。1 層目は通常のウィンドウ（W-MSA）、2 層目はずらしたウィンドウ（SW-MSA）を使います。*

畳み込みの固定された受容野と違い、ウィンドウ注意は内容に応じて参照するピクセルを決められます。これはまさにノイズ除去に必要な性質です。平坦な領域では広く平均し、エッジやテクスチャの周りでは慎重に扱います。 [論文 §II-C](https://arxiv.org/html/2202.14009#S2.SS3) · [論文 §III-B](https://arxiv.org/html/2202.14009#S3.SS2)

## SUNet のアーキテクチャ

SUNet は UNet の畳み込みブロックを Swin Transformer Block に置き換えたモデルです。ネットワークは 3 つの部分からなります：

![SUNet の全体構成](./images/architecture.png)

*SUNet の全体構成。青い矢印が Patch Merging（ダウンサンプリング）、赤い矢印が Dual up-sample（アップサンプリング）、黄色が skip connection です。*

1. **浅い特徴抽出**：3×3 畳み込み 1 層で RGB 画像を 96 チャンネルの特徴に変換し、色やテクスチャといった低周波の情報を捉えます。
2. **UNet による特徴抽出**：エンコーダは Swin Transformer Block で特徴を抽出し、Patch Merging（隣り合う 2×2 のパッチを連結し、線形層でチャンネル数を調整）でダウンサンプリングします。デコーダは Dual up-sample でアップサンプリングし、skip connection でエンコーダの同じ階層の特徴を受け取ります。
3. **再構成**：最後の 3×3 畳み込みで特徴を RGB 画像に戻します。

学習時の設定（`training.yaml`）：入力 256×256、パッチサイズ 4、ウィンドウサイズ 8、埋め込み次元 96。各 Swin Transformer Block は 8 層の Swin Transformer Layer と 8 個のアテンションヘッドを持ちます。 [論文 §III-A](https://arxiv.org/html/2202.14009#S3.SS1) · [SUNet の実装](https://github.com/FanChiMao/SUNet/blob/main/model/SUNet_detail.py#L566)

### Dual up-sample：なぜ転置畳み込みを使わないのか

ベースにした Swin-UNet は patch expanding でアップサンプリングしており、これは転置畳み込み（transposed convolution）と同等です。転置畳み込みは**チェッカーボード状のアーティファクト**（checkerboard artifacts）を生じやすい手法です。出力ピクセルが重なって書き込まれる回数が不均一なため、平坦な領域に規則的な格子模様が現れます。分類タスクなら問題になりませんが、ノイズ除去の出力は画像そのものなので、この模様はそのまま目に見えてしまいます。

そこで **Dual up-sample** を設計しました。2 つのアップサンプリング経路を同時に通し、その結果を融合します。

![Dual up-sample モジュール：上は conv、PReLU、Bilinear、conv、下は conv、PReLU、PixelShuffle、conv。両者を連結し畳み込みで融合する](./images/dual-upsample.png)

*Dual up-sample。双線形補間は滑らかですがぼやけがちで、PixelShuffle は細部を残せますが規則的な乱れが出ることがあります。両者が互いを補います。*

- **双線形補間**：チェッカーボードは出ませんが、結果は滑らかになりがちです。
- **PixelShuffle**（サブピクセル畳み込み）：チャンネルを空間解像度に並べ替えます。学習可能で、細部を保てます。

2 つの経路の出力を連結し、1×1 畳み込みで融合します。以下は倍率 2 の場合のコードです（リポジトリから簡略化し、トークンと画像形式の変換を省いています）： [論文 §III-C](https://arxiv.org/html/2202.14009#S3.SS3) · [UpSample の実装](https://github.com/FanChiMao/SUNet/blob/main/model/SUNet_detail.py#L335)

```python
class UpSample(nn.Module):
    def __init__(self, in_channels, scale_factor=2):
        super().__init__()
        # 経路 1：PixelShuffle
        self.up_p = nn.Sequential(
            nn.Conv2d(in_channels, 2 * in_channels, 1, bias=False),
            nn.PReLU(),
            nn.PixelShuffle(scale_factor),
            nn.Conv2d(in_channels // 2, in_channels // 2, 1, bias=False))
        # 経路 2：双線形補間
        self.up_b = nn.Sequential(
            nn.Conv2d(in_channels, in_channels, 1),
            nn.PReLU(),
            nn.Upsample(scale_factor=scale_factor, mode='bilinear', align_corners=False),
            nn.Conv2d(in_channels, in_channels // 2, 1, bias=False))
        # 連結して 1x1 畳み込みで融合
        self.conv = nn.Conv2d(in_channels, in_channels // 2, 1, bias=False)

    def forward(self, x):            # x: B x C x H x W
        x_p = self.up_p(x)           # B x C/2 x 2H x 2W
        x_b = self.up_b(x)           # B x C/2 x 2H x 2W
        return self.conv(torch.cat([x_p, x_b], dim=1))  # B x C/2 x 2H x 2W
```

## 学習方法

- **データ**：DIV2K の学習用画像 800 枚（平均約 1920×1080）から、1 枚あたり 256×256 のパッチを 100 個ランダムに切り出しました。
- **ノイズ**：各パッチに σ が 5 から 50 の間でランダムなガウスノイズを加えます。そのため、σ ごとに別のモデルを学習せず、**1 つのモデルですべてのノイズ強度に対応**します。
- **損失関数**：L1 loss（ピクセルごとの絶対誤差）。
- **最適化**：Adam。学習率はウォームアップの後、2×10⁻⁴ から 10⁻⁶ まで cosine で減衰させます。
- **ハードウェア**：論文の実験は GTX 1080 Ti 1 枚と PyTorch 1.8.0 で行い、事前学習済みの重みは使わずゼロから学習しました。 [論文 §IV-B](https://arxiv.org/html/2202.14009#S4.SS2) · [training.yaml](https://github.com/FanChiMao/SUNet/blob/main/training.yaml)

## 実験結果

テストセットは CBSD68（カラー画像 68 枚）と Kodak24（24 枚）、ノイズ強度は σ = 10、30、50 です。表の値は PSNR（dB）/ SSIM で、論文の Table I からの引用です： [論文 Table I](https://arxiv.org/html/2202.14009#S3.T1)

**CBSD68**

| 手法 | σ = 10 | σ = 30 | σ = 50 |
|---|---|---|---|
| DnCNN | 36.12 / 0.951 | 30.32 / 0.861 | 27.92 / 0.788 |
| FFDNet | 36.14 / 0.954 | 30.31 / 0.860 | 27.96 / 0.788 |
| DHDN | 36.05 / 0.953 | 30.12 / 0.858 | 27.71 / 0.787 |
| RDUNet | 36.48 / 0.951 | 30.72 / 0.872 | 28.38 / 0.807 |
| **SUNet** | 35.94 / **0.958** | 30.28 / 0.870 | 27.85 / 0.799 |

**Kodak24**

| 手法 | σ = 10 | σ = 30 | σ = 50 |
|---|---|---|---|
| DnCNN | 36.58 / 0.945 | 31.28 / 0.858 | 28.94 / 0.792 |
| FFDNet | 36.80 / 0.946 | 31.39 / 0.860 | 29.10 / 0.795 |
| DHDN | 37.30 / 0.951 | 31.98 / 0.874 | 29.72 / 0.817 |
| RDUNet | 37.29 / 0.901 | 31.97 / 0.874 | 29.72 / 0.818 |
| **SUNet** | 36.79 / **0.953** | 31.82 / **0.899** | 29.54 / 0.810 |

**モデルサイズと計算量**（256×256 のカラー画像）

| 手法 | パラメータ数 | FLOPs |
|---|---|---|
| DnCNN | 558K | 36G |
| FFDNet | 854K | 18G |
| DHDN | 168M | 1019G |
| RDUNet | 166M | 807G |
| **SUNet** | 99M | **30G** |

正直に言うと、SUNet は PSNR ですべてに勝っているわけではありません。最も強い RDUNet と DHDN のほうが 0.2 から 0.6 dB ほど高い値です。私がこの研究で本当に面白いと思うのは、次の 2 点です：

1. **SSIM が非常に競争力がある**：CBSD68 の σ=10、Kodak24 の σ=10 と σ=30 で最高値です。SSIM は構造の類似度を測る指標で、PSNR より人の見た目に近いため、SUNet がエッジやテクスチャをよく保てていることを示しています。
2. **計算量がずっと少ない**：SUNet の FLOPs は 30G だけで、RDUNet の約 3.7%、DHDN の約 3% にとどまり、DnCNN よりも少なくなっています。Swin Transformer はダウンサンプリングされたトークン上で演算しますが、これらの CNN はフル解像度で畳み込みを行うためです。

![σ=50 での見た目の比較：SUNet の PSNR 27.55 が最高](./images/visual-comparison.png)

*CBSD68 の 1 枚を σ=50 で比較したもの（PSNR/SSIM は切り出した領域で計算）。SUNet の PSNR は 27.55 で、全手法の中で最も高い値です。*

## 制約：256×256 の固定入力

SUNet について最もよく聞かれるのは「なぜ 256×256 しか入力できないのか」という質問です。

理由は Swin Transformer の実装にあります。ウィンドウをずらすときに必要な**アテンションマスク**（attention mask）は、モデルを構築する時点で学習時の解像度に合わせて事前に計算されます。サイズが変わると、マスクが合わなくなるのです。そのためリポジトリには `demo_any_resolution.py` も用意しており、重なり合うスライディングウィンドウで任意サイズの画像を処理し、ブロック間に継ぎ目が出ないようにしています。 [demo_any_resolution.py](https://github.com/FanChiMao/SUNet/blob/main/demo_any_resolution.py)

もう 1 つの制約はパラメータ数です。99M は比較表の中で最大です。自己注意の重みは畳み込みカーネルのように空間的に共有されないため、各層がそれぞれの射影行列を持つ必要があるからです。
