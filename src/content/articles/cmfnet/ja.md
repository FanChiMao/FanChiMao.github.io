---
title: 'CMFNet 論文解説：3種類のアテンションで雨滴・霧・ブレを取り除く'
description: 'CMFNet は ICIP 2023 で発表したマルチブランチ画像復元モデルです。網膜から着想を得た3種類のアテンション、混合スキップ接続、そして3つの復元タスクでの実験結果を解説します。'
date: '2026-12-14'
coAuthor: 'gpt'
topic: 'restoration'
tags: ['画像復元', '雨滴除去', 'アテンション', '論文解説']
cover: ./images/cover.png
coverAlt: 'チャネル、画素、空間の3種類のアテンション分岐を持つ CMFNet の全体構成'
lab: ['derain/cmfnet-deraindrop', 'dehaze/cmfnet-dehaze', 'deblur/cmfnet-deblur']
links:
  paper: 'https://ieeexplore.ieee.org/document/10222907'
  arxiv: 'https://arxiv.org/abs/2206.02748'
  code: 'https://github.com/FanChiMao/CMFNet'
  video: 'https://youtu.be/8UCxeuP2A_Q'
  slides: 'https://docs.google.com/presentation/d/1h4Y2CMxx7j6V72kWG5fD_S9Tzn1Vzguh/edit'
---

CMFNet（Compound Multi-branch Feature Fusion Network）は、Tsung-Jung Liu 先生、Kuan-Hsien Liu 先生と共に開発した画像復元モデルです。**ICIP 2023 の会議論文では雨滴除去**に焦点を当て、arXiv のプレプリントには霧除去とブレ除去の実験も収録されています。ここではプレプリントをもとに、各分岐がどんな特徴を捉え、組み合わせるとどこが改善するのかを見ていきます。 [ICIP 2023 の発表](https://rc.signalprocessingsociety.org/conferences/icip-2023/spsicip23vid0137) · [arXiv プレプリント](https://arxiv.org/html/2206.02748)

## なぜ同じ構造で3種類の復元を行うのか

雨滴が付いたガラス越しに撮ると、光が屈折し、背景の一部が見えにくくなります。霧は画面全体のコントラストを下げ、遠くの被写体は輪郭だけになることもあります。モーションブラーは、露光中の動きが重なって輪郭が移動方向ににじむ現象です。

雨滴を取り除くには局所的な位置や輪郭が、霧を取り除くには広い範囲の明るさやコントラストの変化が手がかりになります。CMFNet はこうした異なる手がかりを同じネットワーク構造で扱い、重みはタスクごとに学習します。

## 網膜から着想を得た3種類のアテンション

着想のもとになったのは、網膜神経節細胞が持つ並列の信号経路です。特徴マップを `C × H × W` とすると、アテンションマスクの形状から各分岐の役割が分かります。

| 着想元 | 分岐 | マスクの形状 | 重みの適用方法 |
| --- | --- | --- | --- |
| M 細胞 | チャネルアテンション（CA） | `C × 1 × 1` | 空間全体の平均プーリングを使い、チャネルごとに1つの重みを付ける |
| P 細胞 | 画素アテンション（PA） | `C × H × W` | 位置とチャネルの組み合わせごとに重みを付ける |
| K 細胞 | 空間アテンション（SA） | `1 × H × W` | チャネル方向に情報を集約し、位置ごとの重みを全チャネルで共有する |

たとえば画面の右下に雨滴があるとします。空間アテンションはその領域の重みを変えられ、画素アテンションは同じ位置の特定チャネルにまで注目できます。チャネルアテンションは画像全体の統計を見て、その種類の特徴をどの程度使うか調整します。網膜の信号経路は、この役割分担を考えるきっかけでした。 [プレプリント §3.2](https://arxiv.org/html/2206.02748#S3.SS2)

## CMFNet の構造

![3本の U-Net と RAM、画像と特徴マップの融合経路を示す CMFNet の構造図](./images/architecture.png)

*各分岐に同じ劣化画像を入力します。残差アテンションモジュール（RAM）は RGB 画像と特徴マップを出力します。プレプリントの図1より。*

1. **3本の U-Net** はそれぞれ、2層の 3×3 畳み込みと PReLU で浅い特徴を抽出します。その後、3つの解像度で各分岐に対応するアテンションブロックを3個ずつ使い、デコーダーでは同じ解像度の特徴をスキップ接続で受け取ります。
2. **残差アテンションモジュール（RAM）** は分岐ごとに中間の RGB 画像を生成します。その画像から作ったマスクで、再構成に送る特徴マップを調整します。
3. **最終再構成**では、3枚の RGB 画像を混合スキップ接続（MSC）に渡し、3組の特徴マップはチャネル方向に連結します。2経路をそれぞれ 3×3 畳み込みで RGB に変換して加算すると、復元画像が得られます。 [プレプリント §3.1](https://arxiv.org/html/2206.02748#S3.SS1)

![3つの解像度とエンコーダー・デコーダー間のスキップ接続を示す、1本の U-Net の構造](./images/branch.png)

*各分岐の U-Net は同じ構成を持ち、アテンションの種類が異なります。プレプリントの図2より。*

### Mixed Skip Connection はどう3枚を融合するか

![画素分岐に a、チャネル分岐と空間分岐にそれぞれ (1−a)/2 を掛けて加算する混合スキップ接続](./images/msc.png)

*混合スキップ接続（MSC）。学習するパラメータをシグモイド関数で 0 から 1 の重みに変換します。プレプリントの図3より。*

画素分岐には `a` を割り当て、残りをチャネル分岐と空間分岐に等分します。3つの重みの合計は 1 です。融合の処理を PyTorch で書くと次のようになります。

```python
import torch


def mixed_skip(channel_image, pixel_image, spatial_image, theta):
    pixel_weight = torch.sigmoid(theta)
    other_weight = (1 - pixel_weight) / 2
    return pixel_weight * pixel_image + other_weight * (channel_image + spatial_image)
```

`theta` は誤差逆伝播で学習するスカラーです。同じ学習済みモデルでは、どの画像にも同じ融合比率を適用します。位置やチャネルによって変わる重み付けは各分岐のアテンションが担います。

## 学習方法

- **データ**。雨滴除去には DeRainDrop を使います。霧除去は I-Haze と O-Haze で学習し、Dense-Haze で評価します。ブレ除去は GoPro で学習し、同じ重みを HIDE での評価にも使います。
- **設定**。プレプリントでは基本チャネル数 96、256×256 のクロップ、バッチサイズ 2 を採用し、ランダムな反転と回転を加えます。事前学習なしで Adam を使い、学習率は cosine annealing で 2×10⁻⁴ から 10⁻⁶ まで下げます。公開リポジトリにはタスク別の設定も掲載しています。 [プレプリント §4.1-4.2](https://arxiv.org/html/2206.02748#S4) · [GitHub の学習設定](https://github.com/FanChiMao/CMFNet#train)

### PSNR と SSIM、輪郭を損失関数に入れる

画素単位の L1 や L2 では、さまざまな細部の候補が平均化され、出力が滑らかになりすぎることがあります。そこで **PS loss** で画素誤差と局所構造の両方を考慮し、エッジ損失で復元画像と参照画像のラプラシアン応答を比較します。

$$
\begin{aligned}
\mathcal{L}_{\mathrm{PS}} &= \frac{1 - \mathrm{SSIM}(X, Y)}{\mathrm{PSNR}(X, Y) + 0.005} \\[0.4em]
\mathcal{L}_{\mathrm{edge}} &= \sqrt{\lVert \Delta X - \Delta Y \rVert^2 + \varepsilon^2}, \quad \varepsilon = 10^{-3} \\[0.4em]
\mathcal{L}_{\mathrm{total}} &= \mathcal{L}_{\mathrm{PS}} + 0.05\,\mathcal{L}_{\mathrm{edge}}
\end{aligned}
$$

SSIM が上がると分子が小さくなり、PSNR が上がると分母が大きくなります。分母が正であれば、どちらも損失を下げる方向に働きます。 [プレプリント §3.4](https://arxiv.org/html/2206.02748#S3.SS4)

## 実験結果

下表は **arXiv プレプリントの表1〜3** から抜粋した PSNR（dB）/ SSIM です。雨滴除去の評価には DeRainDrop testA の輝度チャネル Y を使います。 [プレプリント §4.3-4.5](https://arxiv.org/html/2206.02748#S4.SS3)

| タスク | テストセット | CMFNet | 比較手法 |
| --- | --- | --- | --- |
| 雨滴除去 | DeRainDrop testA | 31.49 / **0.933** | DeRaindrop 31.57 / 0.902 |
| 霧除去 | Dense-Haze | 14.46 / **0.533** | AECR-Net 15.80 / 0.466 |
| モーションブラー除去 | GoPro | 30.54 / 0.913 | MPRNet 32.66 / 0.959 |
| モーションブラー除去 | HIDE | 28.23 / 0.882 | MPRNet 30.96 / 0.939 |

雨滴除去と霧除去の SSIM は、それぞれの表で最高でした。ブレ除去では差が大きく、MPRNet より GoPro で 2.12 dB、HIDE で 2.73 dB 低い結果でした。

![DeRainDrop の比較画像。雨滴が付いた入力、比較手法、CMFNet、参照画像を掲載](./images/visual-comparison.png)

*DeRainDrop testB の比較例。背景の輪郭を追うと、雨滴で隠れた部分がどこまで復元されたかが分かります。プレプリントの図6より。*

### アブレーション実験で融合の効果を見る

プレプリントの表4では、GoPro で 128×128 のクロップを用いて 2×10⁴ イテレーション学習し、構成要素を比較しています。

| 構成 | PSNR | SSIM |
| --- | --- | --- |
| PA の単一分岐 + L1 | 28.63 | 0.868 |
| 3分岐 + L1 | 28.88 | 0.873 |
| 3分岐 + PS loss | 28.90 | 0.881 |
| 3分岐 + PS loss + 等重みのスキップ接続（ASC） | 29.08 | 0.886 |
| 3分岐 + PS loss + 混合スキップ接続（MSC） | **29.16** | **0.887** |

L1 の条件では、単一分岐で最も良かった PA から3分岐に増やすと 0.25 dB 向上しました。PS loss にすると SSIM が 0.008 上がり、このブレ除去の設定では MSC を使うことで等重みの接続よりさらに 0.08 dB 向上しました。 [プレプリント §4.6](https://arxiv.org/html/2206.02748#S4.SS6)

## 同じ構造をどこまで使い回せるか

論文の実験が示したのは、**設計を複数の復元タスクに使い回せること**です。それぞれの劣化に合わせた学習データと重みを用意し、評価もタスクごとに行いました。霧と雨滴が同時に写った画像の復元性能は、表の値からは推定できません。
