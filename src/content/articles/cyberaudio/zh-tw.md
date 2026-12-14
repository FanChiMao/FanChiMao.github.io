---
title: 'CyberAudio：從一首歌自動產生分軌和樂譜'
description: 'Intel DevCup 2022 第三名作品。把任意一首歌分離成人聲、鼓、貝斯和其他樂器，再轉錄成 MIDI 和樂譜。這篇介紹音源分離模型 Open-Unmix、音樂轉錄模型 Basic Pitch，以及怎麼用 OpenVINO 讓它們在筆電 CPU 上跑得夠快。'
date: '2026-12-14'
topic: 'audio'
lab: 'music'
tags: ['音源分離', '音樂轉錄', 'OpenVINO', '競賽解讀']
cover: ./images/cover.png
coverAlt: 'CyberAudio 架構圖：歌曲波形經過音源分離模型分成人聲、鼓、貝斯和其他四軌，再經過音樂轉錄模型產生 MIDI 和樂譜'
links:
  code: 'https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup'
---

2022 年，我和五位華碩同事組成 CyberAudio 隊，參加 Intel 主辦的 DevCup，在 60 組隊伍中拿到**第 3 名**。作品是一套「數位音訊系統」：丟進一首歌，它會把各個樂器分開，再把指定的聲部轉成 MIDI 和樂譜。這篇整理它背後的兩個模型，以及把它們搬到 CPU 上執行的過程。 [DevCup 活動頁面](https://makerpro.cc/intel-devcup/)

## 想解決的問題

團隊裡有不少人會彈樂器。聽到喜歡的歌時，常常會想自己彈彈看，但會卡在兩件事：

- **聽不清楚單一樂器。** 流行歌通常有很多樂器和效果器疊在一起，要從中聽出貝斯或某個伴奏的旋律並記譜，非常困難。
- **新歌沒有譜。** 自學時只能等別人扒譜上傳。熱門歌曲還好，冷門一點的歌常常找不到。

所以我們想做的是：**給一首歌，自動拆出各個樂器，再把想練的那一軌轉成樂譜**。

## 整體流程：兩個階段

![CyberAudio 架構：歌曲波形送進音源分離模型（MSS），分成 Vocal、Drums、Bass、Other 四軌；選定的音軌再送進音樂轉錄模型（MT）產生 MIDI，最後轉成樂譜](./images/pipeline.png)

*兩階段架構。圖取自成果報告。*

1. **音源分離**（Music Source Separation，MSS）：把一首歌拆成人聲（Vocals）、鼓（Drums）、貝斯（Bass）和其他（Other）四軌。
2. **音樂轉錄**（Music Transcription，MT）：把分離後的音軌轉成 MIDI，也就是每個音符的音高、開始和結束時間。

有了 MIDI，就能產生樂譜影像，搭配分離出來的伴奏一起播放。 [run_convert.py](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/run_convert.py)

## 第一階段：用 Open-Unmix 分離音源

我們比較了幾個音源分離模型，最後選了 **Open-Unmix**（UMX-L）。它在 MUSDB18 排行榜上排第 8，官方提供預訓練權重，而且我們成功把它轉成 ONNX，能交給 OpenVINO 執行。

Open-Unmix 在**頻域**上工作：

1. **轉到頻域**：用短時距傅立葉轉換（STFT）把 44.1 kHz 的音訊轉成頻譜，視窗 4096 點、每次移動 1024 點，取振幅得到頻譜圖 $|X|$。
2. **各自估計**：四個獨立的模型（人聲、鼓、貝斯、其他各一個）分別從混合的頻譜圖估計自己那一軌的頻譜 $\hat{Y}_j$。
3. **分配能量**：用 Wiener 濾波把混合訊號的每個時頻點，依照各軌估計的能量比例分出去，概念上是一個軟遮罩：

$$
\hat{S}_j(t, f) = \frac{\hat{Y}_j(t, f)^2}{\sum_k \hat{Y}_k(t, f)^2}\; X(t, f)
$$

4. **轉回時域**：對每一軌做反轉換（iSTFT），得到分離後的音訊。

因為四軌的遮罩比例加起來是 1，分離出的四軌加總後會還原成原本的混音，不會憑空多出或少掉聲音。 [Separator 實作](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_source_separation/umx_openvino/umx_openvino.py#L76)

傳統的音源分離也是在頻域上套遮罩，但遮罩是用固定規則設計的，效果有限。深度學習模型是從大量分軌資料中學會「人聲的頻譜長什麼樣子」，分得更乾淨。

## 第二階段：用 Basic Pitch 轉成 MIDI

音樂轉錄我們試過傳統方法和深度學習方法，最後選了 Spotify 的 **Basic Pitch**。它雖然沒有在 MusicNet 上和其他方法比較，但實際測試產生的 MIDI 還原度很高，也能轉成 ONNX。

Basic Pitch 的輸入不是一般的頻譜，而是**常數 Q 轉換**（Constant-Q Transform，CQT）。CQT 的頻率軸是對數刻度：

$$
f_k = f_{\min} \cdot 2^{\,k / b}
$$

其中 $f_{\min}$ 是最低頻率（這裡是鋼琴最低音 27.5 Hz），$b$ 是每個八度的頻率格數。這和音樂的結構剛好吻合：每高八度頻率加倍，十二平均律的每個半音都佔一樣多的格子。Basic Pitch 每個半音用 3 格，可以表現些微的音高偏移（例如推弦或滑音）。

CQT 之後，Basic Pitch 再把**諧波**對齊：一個音除了基頻，還會在 2 倍、3 倍頻率上出現泛音。把頻譜依照這些倍數平移後疊在一起，同一個音的基頻和泛音就會落在同一個位置，模型用幾層小小的卷積就能判斷音高。

模型輸出三張圖，分別是**音符起點**（onset）、**音符持續**和**細緻的音高曲線**，最後用門檻值轉成 MIDI 音符：起點門檻 0.5、持續門檻 0.3、最短音符 58 毫秒。 [轉錄設定](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_transcription/basic_pitch/openvino_inference.py#L38) · [常數](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_transcription/basic_pitch/constants.py)

傳統的轉錄方法是用基頻和泛音的先驗知識估計音高，再用隱藏馬可夫模型（HMM）和 Viterbi 演算法推出最可能的音符序列。它很依賴先驗假設，換一種樂器或音色就容易失準，速度也比較慢。

## 用 OpenVINO 在 CPU 上執行

這兩個模型原本都是搭配 GPU 推論的。比賽的重點之一是用 Intel 的 **OpenVINO** 把模型部署到一般的電腦上，所以我們把它們轉成 ONNX，再交給 OpenVINO 在 CPU 上執行。

轉換時最怕的是結果跑掉。我們把 OpenVINO 版的分離結果和原本 PyTorch 版逐點比較，誤差在 $10^{-6}$ 以內，可以視為相同。 [精度比對](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_source_separation/umx_openvino/umx_openvino.py#L214)

在一台筆電（Intel Core i7-11370H）上的速度：

**處理一首約 4 分鐘的歌**

| 階段 | 模型 | 時間 | benchmark_app 吞吐量 |
| --- | --- | --- | --- |
| 音源分離 | Open-Unmix | 約 1.5 分鐘 | 29.46 FPS |
| 音樂轉錄 | Basic Pitch | 不到 1 分鐘 | 17.22 FPS |

不需要 GPU，一般的筆電就能在幾分鐘內處理完一首歌。

## 成品：一個網頁介面

我們把兩個階段包成一個網頁介面：

- **Home**：首頁，按「START NOW」開始。
- **Transpose**：選擇 mp3 檔和要轉譜的聲部（人聲、貝斯、鼓；其他一定會轉），按下 Transform 開始處理。
- **Your Library**：列出處理好的歌曲，點進去可以看樂譜、切換不同聲部，並播放 MIDI 搭配伴奏。

![CyberAudio 的首頁：背景是鋼琴鍵盤，中間寫著 ALL SHEETS CAN BE SHOWN TO YOU WITH JUST ONE SONG，下方有 START NOW 按鈕](./images/home.jpg)

*首頁。*

![CyberAudio 的樂譜頁：畫面中央顯示轉錄出來的鋼琴樂譜，下方是播放控制列](./images/score.jpg)

*樂譜頁：顯示轉錄出的樂譜，下方可以播放。*

## 心得

**選模型時，能不能部署和準確度一樣重要。** 我們看過 D3Net、Wave-U-Net 等分離模型，最後選的 Open-Unmix 在排行榜上不是第一，但它有現成的預訓練權重、能轉成 ONNX、在 CPU 上也夠快。比賽的目標是一個能實際用的系統，這幾點比多零點幾分更重要。

**分離和轉錄是互相搭配的。** 直接對混音轉錄，不同樂器的音符容易混在一起；先分離再轉錄，轉錄模型面對的就是單一聲部。分離出的音軌也能直接當作練習用的伴奏。

MIDI 也打開了更多應用：轉調、節奏遊戲、風格轉換，都可以建立在這套分軌加轉譜的流程上。
