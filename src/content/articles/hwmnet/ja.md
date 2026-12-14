---
title: 'HWMNet 論文解説：半ウェーブレットアテンションで暗部の細部を取り戻す'
description: 'HWMNet は ICIP 2022 で発表した低照度画像補正モデルです。M-Net+ のマルチスケール構造、半分のチャネルにウェーブレット変換を適用する理由、LOL と MIT-Adobe FiveK での実験結果を解説します。'
date: '2026-12-14'
coAuthor: 'gpt'
topic: 'low-light'
tags: ['低照度画像補正', 'ウェーブレット変換', 'M-Net', '論文解説']
cover: ./images/cover.png
coverAlt: '各解像度に半ウェーブレットアテンションブロックを配置し、SKFF で特徴を融合する HWMNet の4階層構造'
lab: 'brighten/hwmnet-lol'
links:
  paper: 'https://ieeexplore.ieee.org/document/9897503'
  arxiv: 'https://arxiv.org/abs/2203.01296'
  code: 'https://github.com/FanChiMao/HWMNet'
  video: 'https://youtu.be/docLJbxJkyA'
  slides: 'https://docs.google.com/presentation/d/1S9NA2iRXbMGQEcEupBIzcomO-fi4y0i7/edit'
---

HWMNet（Half Wavelet Attention M-Net）は、Tsung-Jung Liu 先生、Kuan-Hsien Liu 先生と共に **ICIP 2022** で発表した低照度画像補正モデルです。SRMNet と同様のマルチスケール構造を、別の復元課題に応用しています。暗い写真を補正するとき、明るさと細部をどう一緒に取り戻せばよいのでしょうか。 [HWMNet プレプリント](https://arxiv.org/abs/2203.01296)

## 暗い写真を明るくすると何が起きるか

暗い写真の明るさを上げると、影に隠れていた模様が見えるようになります。同時に、センサーのノイズも目立ちます。画面全体に同じゲインを掛けると、もともと明るい部分は白飛びしかねません。自然な補正には、全体の明るさと局所的な細部の両方を見る必要があります。

平坦な領域では急な変化を抑えたいことが多く、輪郭や模様の付近では同じような変化を残したい場合があります。HWMNet は一部の特徴をウェーブレット領域に変換し、異なる方向の局所変化を直接扱います。

## M-Net から M-Net+ へ

![左側から4つの解像度の入力を取り込み、右側の SKFF で特徴を融合する HWMNet の全体図](./images/architecture.png)

*HWMNet の4階層構造。左側から各解像度の画像を入力します。橙色の矢印は半ウェーブレットアテンションブロックで、右側はマルチスケール融合です。論文の図1より。*

M-Net は U-Net の左右にマルチスケールの経路を追加した構造です。改良版の **M-Net+** は、異なる解像度の特徴をエンコーダーに取り込み、再構成の前に効率よく融合します。

1. **エンコーダーの主経路**では、Pixel Unshuffle で 2×2 の各値をチャネル方向へ移し、1×1 畳み込みでチャネル数を調整します。
2. **左側の経路**では、元画像をバイリニア補間で段階的に縮小します。各解像度で共通の 3×3 畳み込みから96チャネルの浅い特徴を得て、主経路の特徴に連結します。深い層も、その解像度に縮小した元画像を直接参照できます。
3. **デコーダー**は Pixel Shuffle で主経路の特徴を拡大し、同じ解像度のエンコーダー特徴と連結します。4つの解像度を入力サイズにそろえ、SKFF でチャネルごとに融合し、3×3 畳み込みで RGB の残差を予測して元画像に加えます。 [論文 §3.1-3.2](https://arxiv.org/pdf/2203.01296#page=2) · [モデル実装](https://github.com/FanChiMao/HWMNet/blob/main/model/HWMNet.py)

SKFF の考え方は SRMNet と同じです。あるチャネルについて、入力画像の特徴から4つの解像度への重みを推定し、softmax で合計を1にします。重み付き和なので、融合後もそのチャネルの出力は1チャネル分です。

## Half Wavelet Attention Block

### Haar ウェーブレット変換で何が起こるか

Haar 離散ウェーブレット変換（DWT）は、2×2 の値を4通りの方法で足し引きします。左上、右上、左下、右下を `a, b, c, d` とすると、公開実装の係数は次の順番で得られます。 [ウェーブレット変換の実装](https://github.com/FanChiMao/HWMNet/blob/main/WT/transform.py)

$$
\begin{aligned}
\mathrm{LL} &= \tfrac{1}{2}(\phantom{-}a + b + c + d) && \text{低周波近似} \\
\mathrm{HL} &= \tfrac{1}{2}(-a + b - c + d) && \text{左右の差} \\
\mathrm{LH} &= \tfrac{1}{2}(-a - b + c + d) && \text{上下の差} \\
\mathrm{HH} &= \tfrac{1}{2}(\phantom{-}a - b - c + d) && \text{対角方向の変化}
\end{aligned}
$$

4つの値がすべて同じなら、高周波の係数はすべてゼロです。右側が左側より明るい場合は HL が反応します。4つのサブバンドを合わせると元の値の情報が保たれ、逆ウェーブレット変換（IWT）で元に戻せます。これにより、大まかな明るさと局所的な変化を分けて扱えます。

### なぜ半分のチャネルだけを変換するのか

![HWAB はチャネルを直通経路とウェーブレット経路に分割し、DWT、デュアルアテンション、IWT の後に再結合する](./images/hwab.png)

*半ウェーブレットアテンションブロック。ウェーブレット領域で空間・チャネルアテンションを並列に適用し、空間領域に戻してから直通経路と融合します。論文の図2より。*

入力の形状は `B × C × H × W` です。チャネル方向に半分ずつ分け、一方は空間領域の特徴を保持し、もう一方に DWT を適用します。各チャネルから4つのサブバンドが得られるので、ウェーブレット経路の形状は `B × 2C × H/2 × W/2` になります。元の空間領域の表現を残しつつ、ウェーブレット領域での処理を一部のチャネルに絞れます。

ウェーブレット側では畳み込みの後、**空間アテンション**と**チャネルアテンション**を並列に適用します。2つの出力を連結して 1×1 畳み込みで融合し、元のウェーブレット係数を加えます。IWT で `B × C/2 × H × W` に戻し、直通させた残り半分と連結してから、ブロック入力の残差を加えます。PyTorch でデータの流れを示します。 [論文 §3.3](https://arxiv.org/pdf/2203.01296#page=3) · [HWB の実装](https://github.com/FanChiMao/HWMNet/blob/main/model/HWMNet.py#L138)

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

ウェーブレットの高周波成分はノイズにも反応します。変換で局所変化を表現しやすくし、どんな変化を残すべきかはペア画像から学習します。

## 学習方法

- **LOL** には、600×400 の低照度画像と適正露出画像のペアが学習用に485組、テスト用に15組あります。学習画像1枚につき、256×256 のパッチをランダムに10個切り出します。
- **MIT-Adobe FiveK** では、専門家 C の編集結果を参照画像とし、4,500枚で学習、500枚でテストします。データセットごとに別々の重みを学習します。
- **最適化**には Charbonnier loss（L1 を滑らかにした損失、ε = 10⁻³）を使います。論文では 256×256 のパッチ、バッチサイズ 2、水平・垂直反転を用います。単体の GTX 1080 Ti で Adam を使って最初から学習し、学習率は cosine annealing で 10⁻⁴ から 10⁻⁶ まで下げます。公開リポジトリにはデータセット別の設定もあります。 [論文 §4.1-4.2](https://arxiv.org/pdf/2203.01296#page=3) · [GitHub の学習設定](https://github.com/FanChiMao/HWMNet#train)

## 実験結果

論文の表1〜2から抜粋します。PSNR（dB）と SSIM は高いほど、LPIPS は低いほど優れています。FiveK の比較表には PSNR と SSIM を掲載しています。 [論文 §4.3](https://arxiv.org/pdf/2203.01296#page=4)

**LOL**

| 手法 | PSNR ↑ | SSIM ↑ | LPIPS ↓ |
| --- | --- | --- | --- |
| KinD++ | 21.30 | 0.82 | 0.16 |
| MIRNet | 24.14 | 0.83 | 0.13 |
| LLFlow | **25.19** | **0.93** | **0.11** |
| **HWMNet** | 24.24 | 0.85 | 0.12 |

**MIT-Adobe FiveK**

| 手法 | PSNR ↑ | SSIM ↑ |
| --- | --- | --- |
| DeepUPE | 23.04 | 0.893 |
| MIRNet | 23.73 | **0.925** |
| **HWMNet** | **24.44** | 0.914 |

LOL の3指標ではいずれも論文の表で2位で、PSNR は LLFlow が 0.95 dB 上回りました。400×592 のカラー画像での演算量は **0.92T FLOPs** で、LLFlow の 1.05T、MIRNet の 2.84T より少なくなっています。FiveK では MIRNet より PSNR が 0.71 dB 高く、SSIM は 0.011 低い結果でした。

![LOL の比較画像。低照度入力、HWMNet を含む補正手法、適正露出の参照画像を掲載](./images/visual-comparison.png)

*LOL テストセットの比較例。明るさ、影の細部、色の再現をそれぞれ比べられます。論文の図3より。*

## 自分の画像に適用するとき

4階層のネットワークでは3回の2倍ダウンサンプリングを行い、最も深い層のウェーブレット変換でも縦横のサイズが偶数である必要があります。公開の `demo.py` では、鏡映パディングで縦横を **16 の倍数**にそろえ、推論後に元のサイズへ切り戻しています。 [推論スクリプト](https://github.com/FanChiMao/HWMNet/blob/main/demo.py#L62)

LOL の参照は適正露出画像で、FiveK の参照は専門家 C の編集画像です。スコアは各モデルがそれぞれの参照にどれだけ近づけたかを示します。カメラの色処理が異なる場合や、ノイズの多い暗部では、入力に残っている信号の量が復元できる細部を左右します。
