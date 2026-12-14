---
title: 'CyberAudio：1 曲からパート別の音源と楽譜を自動生成する'
description: 'Intel DevCup 2022 で 3 位になった作品です。任意の曲をボーカル、ドラム、ベース、その他の楽器に分離し、MIDI と楽譜に変換します。音源分離モデル Open-Unmix、自動採譜モデル Basic Pitch、そして OpenVINO でノート PC の CPU でも十分速く動かした方法を紹介します。'
date: '2026-12-14'
topic: 'audio'
lab: 'music'
tags: ['音源分離', '自動採譜', 'OpenVINO', 'コンペ解説']
cover: ./images/cover.png
coverAlt: 'CyberAudio の構成図：曲の波形を音源分離モデルでボーカル、ドラム、ベース、その他の 4 トラックに分け、採譜モデルで MIDI と楽譜を生成する'
links:
  code: 'https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup'
---

2022 年、ASUS の同僚 5 人と CyberAudio チームを組んで Intel 主催の DevCup に参加し、60 チーム中 **3 位**になりました。作ったのは「デジタルオーディオシステム」です。曲を入れると楽器ごとに分離し、指定したパートを MIDI と楽譜に変換します。この記事では、その裏にある 2 つのモデルと、それらを CPU で動かすまでの過程をまとめます。 [DevCup のページ](https://makerpro.cc/intel-devcup/)

## 解決したかった問題

チームには楽器を弾く人が何人もいました。好きな曲を聴くと自分でも弾いてみたくなりますが、2 つの壁があります。

- **1 つの楽器だけを聴き取れない。** ポップスは多くの楽器やエフェクトが重なっていて、ベースラインや伴奏のメロディーを聴き取って譜面に起こすのはとても難しい作業です。
- **新しい曲には楽譜がない。** 独学では、誰かが耳コピして公開するのを待つしかありません。人気曲ならまだしも、少しマイナーな曲は見つからないことがよくあります。

そこで目指したのは、**曲を入れるだけで楽器ごとに自動で分け、練習したいトラックを楽譜にする**ことです。

## 全体の流れ：2 段階

![CyberAudio の構成：曲の波形を音源分離モデル（MSS）に入れて Vocal、Drums、Bass、Other の 4 トラックに分け、選んだトラックを採譜モデル（MT）に入れて MIDI を生成し、楽譜にする](./images/pipeline.png)

*2 段階の構成。図は成果報告書より。*

1. **音源分離**（Music Source Separation、MSS）：曲をボーカル（Vocals）、ドラム（Drums）、ベース（Bass）、その他（Other）の 4 トラックに分けます。
2. **自動採譜**（Music Transcription、MT）：分離したトラックを MIDI に変換します。つまり各音符の音高、開始時刻、終了時刻です。

MIDI があれば楽譜の画像を生成でき、分離した伴奏と一緒に再生できます。 [run_convert.py](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/run_convert.py)

## 第 1 段階：Open-Unmix による音源分離

いくつかの音源分離モデルを比較し、**Open-Unmix**（UMX-L）を選びました。MUSDB18 のランキングで 8 位、公式の学習済み重みがあり、ONNX への変換にも成功して OpenVINO で動かせたためです。

Open-Unmix は**周波数領域**で処理します。

1. **周波数領域へ**：短時間フーリエ変換（STFT）で 44.1 kHz の音声をスペクトログラムに変換します。窓は 4096 サンプル、シフトは 1024 サンプルで、振幅を取ったものが $|X|$ です。
2. **パートごとに推定**：4 つの独立したモデル（ボーカル、ドラム、ベース、その他）が、混合音のスペクトログラムから自分のパートのスペクトログラム $\hat{Y}_j$ を推定します。
3. **エネルギーを配分**：Wiener フィルタで、混合音の各時間周波数点を、各パートの推定エネルギーの比率で分配します。考え方としてはソフトマスクです。

$$
\hat{S}_j(t, f) = \frac{\hat{Y}_j(t, f)^2}{\sum_k \hat{Y}_k(t, f)^2}\; X(t, f)
$$

4. **時間領域へ戻す**：パートごとに逆変換（iSTFT）をかけて、分離した音声を得ます。

4 つのマスクの比率を足すと 1 になるため、分離した 4 トラックを足し合わせると元の混合音に戻ります。音が勝手に増えたり消えたりしません。 [Separator の実装](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_source_separation/umx_openvino/umx_openvino.py#L76)

従来の音源分離も周波数領域でマスクをかけますが、マスクは固定のルールで設計されていて効果に限界がありました。深層学習モデルは大量のマルチトラックデータから「ボーカルのスペクトルはどう見えるか」を学ぶため、よりきれいに分離できます。

## 第 2 段階：Basic Pitch で MIDI に変換

採譜では従来の手法と深層学習の手法を試し、Spotify の **Basic Pitch** を選びました。MusicNet でほかの手法と比較されてはいませんが、実際に試すと生成される MIDI の再現度が高く、ONNX にも変換できました。

Basic Pitch の入力は通常のスペクトログラムではなく、**定 Q 変換**（Constant-Q Transform、CQT）です。CQT の周波数軸は対数スケールになっています。

$$
f_k = f_{\min} \cdot 2^{\,k / b}
$$

$f_{\min}$ は最低周波数（ここではピアノの最低音 27.5 Hz）、$b$ は 1 オクターブあたりの周波数ビンの数です。これは音楽の構造とちょうど一致します。1 オクターブ上がると周波数は 2 倍になり、平均律の半音はどれも同じ数のビンを占めます。Basic Pitch は半音あたり 3 ビンを使うため、チョーキングやスライドのような細かな音高のずれも表せます。

CQT のあと、Basic Pitch は**倍音**をそろえます。1 つの音には基音のほかに、2 倍、3 倍の周波数に倍音が現れます。スペクトログラムをこれらの倍率でずらして重ねると、同じ音の基音と倍音が同じ位置に並ぶため、数層の小さな畳み込みで音高を判断できます。

モデルは**音の立ち上がり**（onset）、**音の持続**、**細かな音高曲線**の 3 枚のマップを出力し、しきい値で MIDI の音符に変換します。立ち上がりのしきい値は 0.5、持続のしきい値は 0.3、最短の音符は 58 ミリ秒です。 [採譜の設定](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_transcription/basic_pitch/openvino_inference.py#L38) · [定数](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_transcription/basic_pitch/constants.py)

従来の採譜は、基音と倍音に関する事前知識で音高を推定し、隠れマルコフモデル（HMM）と Viterbi アルゴリズムで最もありそうな音符の並びを求める方法でした。事前の仮定に強く依存するため、楽器や音色が変わると精度が落ちやすく、速度も遅めです。

## OpenVINO で CPU 上で動かす

2 つのモデルはもともと GPU で推論する前提でした。コンペの主眼の 1 つが Intel の **OpenVINO** で一般的なパソコンにモデルを展開することだったので、ONNX に変換し、OpenVINO で CPU 上で動かしました。

変換で一番怖いのは結果がずれることです。OpenVINO 版の分離結果を元の PyTorch 版と 1 点ずつ比較したところ、誤差は $10^{-6}$ 以内で、同じとみなせる結果でした。 [精度の比較](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_source_separation/umx_openvino/umx_openvino.py#L214)

ノート PC（Intel Core i7-11370H）での速度：

**約 4 分の曲を処理した場合**

| 段階 | モデル | 時間 | benchmark_app のスループット |
| --- | --- | --- | --- |
| 音源分離 | Open-Unmix | 約 1.5 分 | 29.46 FPS |
| 自動採譜 | Basic Pitch | 1 分未満 | 17.22 FPS |

GPU は不要で、一般的なノート PC でも数分で 1 曲を処理できます。

## 完成品：Web インターフェース

2 つの段階を Web インターフェースにまとめました。

- **Home**：トップページ。「START NOW」を押して始めます。
- **Transpose**：mp3 ファイルと採譜したいパート（ボーカル、ベース、ドラム。その他は常に変換）を選び、Transform を押します。
- **Your Library**：処理済みの曲の一覧です。開くと楽譜を表示し、パートを切り替え、伴奏と一緒に MIDI を再生できます。

![CyberAudio のトップページ：背景にピアノの鍵盤、中央に ALL SHEETS CAN BE SHOWN TO YOU WITH JUST ONE SONG の文字、その下に START NOW ボタン](./images/home.jpg)

*トップページ。*

![CyberAudio の楽譜ページ：中央に採譜したピアノの楽譜、下に再生コントロール](./images/score.jpg)

*楽譜ページ。採譜した楽譜を表示し、下で再生できます。*

## 振り返り

**モデル選びでは、展開できるかどうかも精度と同じくらい重要。** D3Net や Wave-U-Net などの分離モデルも検討しましたが、最終的に選んだ Open-Unmix はランキング 1 位ではありません。それでも学習済み重みがあり、ONNX に変換でき、CPU でも十分速く動きました。実際に使えるシステムを作るという目標には、わずかなスコアの差よりもこちらが大切でした。

**分離と採譜は組み合わせて生きる。** 混合音をそのまま採譜すると、異なる楽器の音符が混ざりがちです。先に分離すれば、採譜モデルは単一のパートだけを相手にできます。分離したトラックは、そのまま練習用の伴奏にもなります。

MIDI はさらに多くの応用にもつながります。移調、リズムゲーム、スタイル変換なども、この「分離してから採譜する」流れの上に作れます。
