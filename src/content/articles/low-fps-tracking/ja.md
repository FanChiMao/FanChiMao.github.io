---
title: '低フレームレート車両追跡：AI CUP 2024 準優勝の手法とその後の特許'
description: '1 秒に 1 枚しかない交差点カメラの映像で車を追跡する。AI CUP 2024 で 286 チーム中 2 位になった手法として、検出器のアンサンブル、OSNet の外観特徴、IoU を使わないトラッカー、そして特許化の際に加えた方向回帰モデルを紹介します。'
date: '2026-12-14'
topic: 'tracking'
tags: ['マルチオブジェクト追跡', '物体検出', 'ReID', 'コンペ解説']
cover: ./images/cover.png
coverAlt: '追跡の流れ：1 秒 1 枚の交差点画像が物体検出、車両の切り出し、特徴抽出を経て、独自のトラッカーが番号付きの枠を出力する'
lab: 'track'
links:
  code: 'https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking'
  report: 'https://drive.google.com/file/d/1QTJYdmQ3_8ppwGKZ8fVVssbLCv1NZZKb/view?usp=sharing'
  patent: 'https://patents.google.com/patent/TWM681536U'
---

2024 年春、ASUS の同僚 4 人と TEAM_5045 として AI CUP の「AI が切り拓く移動の未来：クロスカメラ多目標車両追跡コンペティション」に参加し、286 チーム中 **2 位**になりました。その後、追跡手法をさらに一歩進め、ASUS が台湾の実用新案 **TWM681536U**（2026 年 4 月公告）として出願しました。この記事では、コンペでの手法、この課題で通用しなかった定番の技術、そして特許版で何を変えたかをまとめます。 [コンペのページ](https://tbrain.trendmicro.com.tw/Competitions/Details/33) · [技術レポート](https://drive.google.com/file/d/1QTJYdmQ3_8ppwGKZ8fVVssbLCv1NZZKb/view?usp=sharing)

## 課題：1 秒に 1 枚の監視カメラ映像

マルチオブジェクト追跡（Multi-Object Tracking、MOT）の仕事は 2 つです。各フレームのすべての車を見つけること、そして同じ車に動画全体で同じ番号を付け続けることです。

このコンペの特徴は**フレームレート**でした。提供されたのは交差点の監視カメラの画像で、およそ **1 秒に 1 枚**（1 fps）です。普通の動画は 1 秒に 24 から 30 フレームあり、前後のフレームで車はほとんど動きません。1 fps では、2 枚の間に車が画面の半分ほど移動することもあり、まるで瞬間移動のように見えます。

![上段は普通の動画の隣り合う 2 フレームで、車の位置はほぼ同じ。下段はコンペのデータの隣り合う 2 枚で、赤いセダンが大きく移動している](./images/low-fps.jpg)

*上段：普通の動画の隣り合う 2 フレーム。下段：コンペのデータの隣り合う 2 枚で、移動量がずっと大きい。図は技術レポートより。*

評価は **IDF1 と MOTA の合計**で、満点は 2 です。

$$
\mathrm{MOTA} = 1 - \frac{\mathrm{FN} + \mathrm{FP} + \mathrm{IDSW}}{\mathrm{GT}}, \qquad
\mathrm{IDF1} = \frac{2\,\mathrm{IDTP}}{2\,\mathrm{IDTP} + \mathrm{IDFP} + \mathrm{IDFN}}
$$

MOTA は主に検出の正確さを見ます。見逃した車（FN）、余分な枠（FP）、番号の入れ替わり（IDSW）がすべて減点になります。IDF1 は番号が最後まで正しく保たれているかを見ます。私たちの Private Leaderboard のスコアは **1.258840** でした。 [評価コード](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/common/mot_evaluator.py#L30)

## 定番のトラッカーが通用しない理由

DeepSORT や ByteTrack といった定番のトラッカーは、どれも**位置で対応付け**ます。

- **IoU による対応付け**：前後のフレームの検出枠がどれだけ重なるかを比べ、重なりが大きいほど同じ車とみなします。
- **カルマンフィルタ**（Kalman Filter）：過去の位置と速度から次の位置を予測し、その予測と対応付けます。

どちらもフレーム間の移動が小さいことが前提です。1 fps のデータでは、同じ車の前後 2 枚の IoU は**ほとんどが 0** で、パラメータをいくら調整してもうまくいきませんでした。カルマンフィルタもカメラの角度や速度の変化に影響され、Public テストセットでは最も単純な線形予測よりスコアが低くなりました。

そこで方針ははっきりしました。**IoU を一切使わず、外観特徴だけで対応付けるトラッカーを作る**ことです。 [技術レポート 3 Innovation](https://drive.google.com/file/d/1QTJYdmQ3_8ppwGKZ8fVVssbLCv1NZZKb/view?usp=sharing)

## 全体の流れ

![全体の流れ：1 秒 1 枚の入力画像を物体検出モデルに通し、車ごとに切り出して特徴抽出モデルに渡し、得られた特徴を低フレームレート向けのトラッカーが処理して、追跡番号付きの結果を出力する](./images/pipeline.png)

*全体の流れ。図は GitHub リポジトリより。*

流れは 3 つの部分に分かれます。

1. **検出器**（Detector）：各画像のすべての車を枠で囲みます。
2. **特徴抽出器**（Extractor）：車を 1 台ずつ切り出し、512 次元の外観特徴ベクトルに変換します。
3. **トラッカー**（Tracker）：前後の画像の特徴を比べてどの車がどれかを決め、各車に追跡番号を付けます。

## 検出器：4 つのモデルのアンサンブル

検出の質は MOTA に直結するため、1 つのモデルではなく、4 つの YOLO モデルの結果を統合しました。

**アンサンブルした 4 つの検出器**

| モデル | 学習データ | アンサンブル重み |
| --- | --- | --- |
| YOLOv9-c（0902） | 公式学習データ。0902 で始まる画像を検証用に除外 | 0.80 |
| YOLOv9-c（1016） | 公式学習データ。1016 で始まる画像を検証用に除外 | 0.76 |
| YOLOv8-x | 公式学習データに BDD100K と UA-DETRACE を追加 | 0.75 |
| YOLOv8-World | 学習なし。事前学習モデルに「car」と「bus」を入力 | 0.70 |

2 つの YOLOv9-c は異なる日付の画像で検証しているため、見ているデータの分布が少し違います。YOLOv8-x は公開されている車両データセットを 2 つ多く学習しています。YOLOv8-World はオープンボキャブラリ（open-vocabulary）の検出モデルで、探したい物体の名前を入力するだけで使え、追加学習は不要です。ほかのモデルが見逃した車を補う役割です。 [Detector の記録](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Detector/README.md)

4 つのモデルの枠は **Weighted Boxes Fusion（WBF）** で統合します。最高スコアの枠だけを残す NMS と違い、WBF は重なる枠（IoU 0.5 超）を信頼度で重み付けして平均します。

$$
x_{\text{fused}} = \frac{\sum_i c_i\, x_i}{\sum_i c_i}
$$

$x_i$ は $i$ 番目の枠の座標、$c_i$ はその信頼度（さらにモデルのアンサンブル重みを掛けたもの）です。各モデルの位置のずれは、平均することで一部が打ち消し合います。 [WBF の実装](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Detector/ensemble_detector.py#L69)

アンサンブルの代償は速度です。RTX 2070（8 GB）1 枚でテストセット全体を処理した場合：

**検出器の数と推論時間**

| 検出器 | 時間 |
| --- | --- |
| 1 個（YOLOv9-c） | 約 45 分 |
| 2 個（+ YOLOv8-x） | 約 1 時間 |
| 3 個（+ YOLOv8-World） | 約 2 時間 |
| 4 個（+ 2 つ目の YOLOv9-c） | 約 2.5 時間 |

コンペはスコア重視なので 4 つ使いましたが、実運用では必要に応じて速度と精度のバランスを選べます。 [README の推論時間](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking#-quick-inference)

## 特徴抽出器：OSNet で車を見分ける

位置が使えない以上、「その車がどう見えるか」で見分けるしかありません。これは**再識別**（Re-Identification、ReID）の問題です。

特徴抽出器には **OSNet**（Omni-Scale Network）を使いました。もともとは人物 ReID 用に設計されたモデルで、同じ層の中で複数のスケールを同時に見るのが特徴です。小さいスケールではライトやナンバープレート周りの細部を、大きいスケールでは車種や色を捉えます。大量の道路車両で学習済みのモデルから始め、コンペのデータでファインチューニングしました。

- 公式アノテーションの追跡番号に従って、すべての画像から車を切り出し、同じ車を同じフォルダに入れて 1 つのクラスとして扱います。
- ランダムに 80% を学習、20% を検証に使います。

学習した OSNet は車ごとに **512 次元**のベクトルを出力します。同じ車のベクトルは異なる画像でも近く、別の車とは離れます。 [Extractor の学習](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Extractor/README.md)

## トラッカー：外観だけで対応付ける

トラッカーは **Tracklet**（軌跡の断片）の集合を管理します。Tracklet は追跡中の車 1 台を表し、番号、現在の枠、外観特徴を持ちます。新しい画像が来るたびに：

1. **類似度の計算**：各 Tracklet と新しく検出された各車をコサイン類似度で比べます。
2. **1 対 1 の対応付け**：$1 - \cos$ をコスト行列とし、**ハンガリアン法**で総コストが最小になる 1 対 1 の組み合わせを求めます（scipy の `linear_sum_assignment`）。
3. **フィルタ**：対応付けた後も類似度が **0.6** 未満の組は採用しません。
4. **更新**：対応が取れた Tracklet は新しい枠と特徴に更新し、対応の取れなかった新しい車には新しい Tracklet を作ります。

$$
\cos(\mathbf{f}_i, \mathbf{f}_j) = \frac{\mathbf{f}_i \cdot \mathbf{f}_j}{\lVert \mathbf{f}_i \rVert\, \lVert \mathbf{f}_j \rVert}
$$

```python
def match_features(previous_features, current_features, direction_matrix, threshold=0.5):
    similarity_matrix = 1 - cdist(previous_features, current_features, 'cosine')
    cost_matrix = 1 - similarity_matrix
    cost_matrix[~direction_matrix] = 1e10          # 方向が不自然な組は除外

    row_ind, col_ind = linear_sum_assignment(cost_matrix)   # ハンガリアン法
    return [(r, c) for r, c in zip(row_ind, col_ind)
            if similarity_matrix[r, c] >= threshold]
```

*対応付けの関数（元のコードを簡略化。コンペの設定では threshold は 0.6）。* [match_features の実装](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Extractor/model/feature_extractor.py#L29)

車が画面から出ていく処理も重要です。そうしないと古い Tracklet が残り続け、新しい車の対応を横取りしてしまいます。

- 各 Tracklet は直前の中心点の移動量を覚えていて、**線形予測**で次の位置を推定します。対応が取れず、予測位置が画面（1280×720）の外に出たら、車は去ったとみなします。
- **3 枚**続けて対応が取れなかった Tracklet も削除します。
- 別のカメラの映像に切り替わったら、すべての Tracklet をリセットします。カメラ間の照合はしていません。カメラごとのサンプルがもともと少なく、カメラ間の照合を加えるとかえって誤りが増えると考えたためです。 [Tracklet の実装](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Tracker/tacker.py#L63)

### 方向の制限：コンペ版の抜け穴

コードにはもう 1 つアイデアがあります。前の画像で前に進んでいた車が、次の画像で急に逆方向に走ることはありません。そこで 2 枚の間の移動から Tracklet の方向を求め、候補の車との方向の差が **120 度**を超えたら対応付けを禁止しました（上のコードの `direction_matrix`）。

問題は、**検出されたばかり**の車には枠が 1 つしかなく、移動量がないので方向もないことです。コンペ版のコードはそれをゼロベクトルとして比較していたため、この制限は実際には 1 組も除外していませんでした。つまり、コンペの成績はすべて外観特徴による対応付けから来ています。 [are_directions_opposite](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Tracker/tacker.py#L50) · [方向行列](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/inference_testset.py#L138)

この抜け穴こそ、後に特許化する際に解決しようとした問題です。

## 特許版：画像から直接方向を読み取る

特許 TWM681536U の構成はコンペ版と同じ（検出、特徴抽出、追跡）ですが、**方向回帰モデル**（Direction Regressor）が加わっています。

- ゼロから学習した CNN で、切り出した車の画像 1 枚から、その**進行方向の角度**（1 から 360 度）を直接出力します。
- 学習データは「車の画像と進行方向の角度」のペアです。

これにより、現れたばかりの車でも画像 1 枚から向きがわかり、2 枚目を待って移動量を測る必要がなくなります。

対応付けのコストも、外観だけでなく外観と方向の両方を考慮するものになりました。

$$
C_{ij} = \alpha\,\bigl(1 - \cos(\mathbf{f}_i, \mathbf{f}_j)\bigr) + \beta\, D(\Delta\theta_{ij})
$$

第 1 項はコンペ版と同じ外観の差です。第 2 項の $D$ は方向のコストで、方向の変化 $\Delta\theta$ が制限角度 $\theta_{\max}$（120 度。1 フレーム間隔で車が曲がれる最大の角度と考えられます）に近いほど大きくなり、$\theta_{\max}$ を超えると無限大になって、その組は除外されます。特許では $\alpha$ と $\beta$ はどちらも 1 です。 [特許 TWM681536U](https://patents.google.com/patent/TWM681536U)

特許ではさらに 2 点を整理しています。

- **適用範囲**：1 から 10 fps の超低フレームレート映像と明確に定義しています。
- **カメラ間**：現場に複数のカメラがある場合、特徴抽出器の学習時にカメラ番号を加えることで、カメラをまたいだ追跡も可能になります。

## 試したがうまくいかなかった方法

コンペの途中で試し、最終的に採用しなかった方法もあります。

**夜を昼に変換する。** 夜間は検出結果が明らかに昼より悪かったため、敵対的生成ネットワーク（GAN）で夜の画像を昼のスタイルに変換してみました。しかし変換後の画像にはノイズやアーティファクトが多く、かえって検出の邪魔になりました。最終的には夜間を特別扱いせず、アンサンブルで全体の精度を上げることにしました。

![左は元の夜間の交差点画像、右は GAN で昼のスタイルに変換した結果で、目立つノイズとテクスチャのアーティファクトがある](./images/night-to-day.jpg)

*左：元の夜間画像。右：GAN で変換した結果。*

**フレームを補間する。** フレームが少なすぎるなら、動画のフレーム補間（video frame interpolation）で 2 枚の間を埋められないか。問題は 1 秒という間隔が長すぎることで、補間された画像は残像だけで本当の中間状態にはならず、かえって検出器が存在しない車を検出してしまいました。

![フレーム補間で作った中間の画像。交差点の車が半透明の残像になっている](./images/interpolation.jpg)

*補間で作った中間の画像：車が半透明の残像になっている。* [技術レポート 5 Analysis and Conclusion](https://drive.google.com/file/d/1QTJYdmQ3_8ppwGKZ8fVVssbLCv1NZZKb/view?usp=sharing)

2 つの失敗が示す結論は同じです。低フレームレートでは、データを普通の動画に「戻そう」とするより、最初から連続性に頼らない追跡方法を設計するほうがよい、ということです。

## AI ラボの簡易版

AI ラボの車両追跡は、この手法の簡易版です。YOLOv9-c 検出器 1 つと OSNet の特徴だけを使い、対応付けはコンペ版と同じです（実際には効いていなかった方向の制限は省いています）。すべてブラウザの中で動きます。4 つの検出器のアンサンブルと特許の方向回帰モデルは入れていません。前者は遅すぎ、後者はまだ公開された重みがないためです。
