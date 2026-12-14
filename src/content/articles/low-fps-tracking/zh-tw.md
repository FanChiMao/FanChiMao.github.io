---
title: '低影格率車輛追蹤：AI CUP 2024 第二名方案與後來的專利'
description: '在每秒只有一張影像的路口監視器畫面裡追蹤車輛。這篇整理我們在 AI CUP 2024 拿到 286 隊中第 2 名的做法：模型集成的偵測器、OSNet 外觀特徵、不靠 IoU 的追蹤器，以及後來寫成專利時加入的方向回歸模型。'
date: '2026-12-14'
topic: 'tracking'
tags: ['多目標追蹤', '物件偵測', 'ReID', '競賽解讀']
cover: ./images/cover.png
coverAlt: '追蹤流程圖：每秒一張的路口影像經過物件偵測、裁切車輛、特徵提取，再由自訂追蹤器輸出帶有編號的車輛框'
lab: 'track'
links:
  code: 'https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking'
  report: 'https://drive.google.com/file/d/1Lzh9F76LVzpfDlPsITBbl5rvRX9_pFtB/view?usp=sharing'
  patent: 'https://patents.google.com/patent/TWM681536U'
---

2024 年春天，我和四位華碩同事以 TEAM_5045 參加 AI CUP 的「AI 驅動出行未來：跨相機多目標車輛追蹤競賽」，最後在 286 支隊伍中拿到 **第 2 名**。後來我們把追蹤方法再往前推一步，由華碩申請成新型專利 **TWM681536U**（2026 年 4 月公告）。這篇整理比賽時的做法、哪些常見技巧在這個題目上失效，以及專利版本改了什麼。 [競賽頁面](https://tbrain.trendmicro.com.tw/Competitions/Details/33) · [技術報告](https://drive.google.com/file/d/1Lzh9F76LVzpfDlPsITBbl5rvRX9_pFtB/view?usp=sharing)

## 題目：每秒一張的監視器畫面

多目標追蹤（Multi-Object Tracking，MOT）要做兩件事：在每一張影像裡找出所有車輛，並且讓同一台車在整段影片裡維持同一個編號。

這個比賽的特別之處在於**影格率**。官方提供的是路口監視器的影像，大約**每秒只有一張**（1 fps）。一般影片每秒有 24 到 30 張，前後兩張之間車子只移動一點點；到了 1 fps，車子在兩張影像之間可能已經移動了大半個畫面，看起來就像瞬間移動。

![上排是一般影片中相鄰的兩張影像，車子位置幾乎相同；下排是比賽資料中相鄰的兩張影像，紅色轎車已經移動了很長一段距離](./images/low-fps.jpg)

*上排：一般影片的相鄰兩張。下排：比賽資料的相鄰兩張，車輛的位移大得多。圖取自技術報告。*

評分是 **IDF1 與 MOTA 相加**，滿分是 2：

$$
\mathrm{MOTA} = 1 - \frac{\mathrm{FN} + \mathrm{FP} + \mathrm{IDSW}}{\mathrm{GT}}, \qquad
\mathrm{IDF1} = \frac{2\,\mathrm{IDTP}}{2\,\mathrm{IDTP} + \mathrm{IDFP} + \mathrm{IDFN}}
$$

MOTA 主要看偵測準不準：漏掉的車（FN）、多框的車（FP）和編號換掉的次數（IDSW）都會扣分。IDF1 則看編號是否一路維持正確。我們在 Private Leaderboard 的分數是 **1.258840**。 [評分程式](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/common/mot_evaluator.py#L30)

## 為什麼常見的追蹤器在這裡失效

DeepSORT、ByteTrack 這類常用的追蹤器，核心都是**用位置來配對**：

- **IoU 配對**：比較前後兩張的偵測框重疊多少，重疊越多越可能是同一台車。
- **卡爾曼濾波**（Kalman Filter）：根據過去的位置和速度預測下一張的位置，再拿預測結果去配對。

兩者都假設前後兩張之間車子移動很小。在 1 fps 的資料上，同一台車前後兩張的 IoU **大多數是 0**，怎麼調參數效果都不理想。卡爾曼濾波也受監視器角度、車速變化影響，在 Public 測試集上的分數反而比最簡單的線性預測差。

所以我們的方向很明確：**設計一個完全不靠 IoU、只靠外觀特徵配對的追蹤器**。 [技術報告 參、創新性](https://drive.google.com/file/d/1Lzh9F76LVzpfDlPsITBbl5rvRX9_pFtB/view?usp=sharing)

## 整體流程

![整體流程：每秒一張的輸入影像先經過物件偵測模型，裁切出每台車後送進特徵提取模型，得到的特徵再交給為低影格率設計的追蹤器，輸出帶有追蹤編號的結果](./images/pipeline.png)

*整體流程。圖取自 GitHub repo。*

流程分成三個部分：

1. **偵測器**（Detector）：在每張影像中框出所有車輛。
2. **特徵提取器**（Extractor）：把每台車裁切下來，轉成一個 512 維的外觀特徵向量。
3. **追蹤器**（Tracker）：比較前後兩張的特徵，決定哪台車是哪台，給每台車一個追蹤編號。

## 偵測器：四個模型的集成

偵測器的品質直接決定 MOTA，所以我們沒有只用一個模型，而是把四個 YOLO 模型的結果合在一起：

**集成的四個偵測器**

| 模型 | 訓練資料 | 集成權重 |
| --- | --- | --- |
| YOLOv9-c（0902） | 官方訓練集，留 0902 開頭的影像做驗證 | 0.80 |
| YOLOv9-c（1016） | 官方訓練集，留 1016 開頭的影像做驗證 | 0.76 |
| YOLOv8-x | 官方訓練集，加上 BDD100K 和 UA-DETRACE | 0.75 |
| YOLOv8-World | 不訓練，直接用預訓練模型，輸入文字「car」和「bus」 | 0.70 |

兩個 YOLOv9-c 用不同日期的影像做驗證，看到的資料分布略有不同。YOLOv8-x 多看了兩個公開的車輛資料集。YOLOv8-World 是開放詞彙（open-vocabulary）的偵測模型，可以直接輸入想找的物件名稱，不需要額外訓練，用來補其他模型漏掉的車。 [Detector 紀錄](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Detector/README.md)

四個模型的框用 **Weighted Boxes Fusion（WBF）** 合併。和只留下最高分框的 NMS 不同，WBF 把重疊（IoU 超過 0.5）的框依照信心分數加權平均：

$$
x_{\text{fused}} = \frac{\sum_i c_i\, x_i}{\sum_i c_i}
$$

其中 $x_i$ 是第 $i$ 個框的座標，$c_i$ 是它的信心分數（再乘上該模型的集成權重）。每個模型各自的位置誤差，平均之後會互相抵消一部分。 [WBF 實作](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Detector/ensemble_detector.py#L69)

集成的代價是速度。在單張 RTX 2070（8 GB）上跑完整個測試集：

**模型數量與推論時間**

| 偵測器 | 時間 |
| --- | --- |
| 1 個（YOLOv9-c） | 約 45 分鐘 |
| 2 個（+ YOLOv8-x） | 約 1 小時 |
| 3 個（+ YOLOv8-World） | 約 2 小時 |
| 4 個（+ 第二個 YOLOv9-c） | 約 2.5 小時 |

比賽追求分數所以用了四個；實際部署時可以依需求在速度和準確度之間取捨。 [README 推論時間](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking#-quick-inference)

## 特徵提取器：用 OSNet 認車

既然不能靠位置，就只能靠「這台車長什麼樣子」來認車。這是**重新辨識**（Re-Identification，ReID）的問題。

我們用 **OSNet**（Omni-Scale Network）作為特徵提取器。它原本是為行人 ReID 設計的，特色是在同一層裡同時看多種尺度的特徵：小尺度看車燈、車牌附近的細節，大尺度看車型和顏色。我們從一個用大量道路車輛訓練過的預訓練模型開始，再用比賽資料微調：

- 依照官方標註的追蹤編號，把每台車從所有影像中裁切出來，同一台車放在同一個資料夾，當作同一個類別。
- 隨機取 80% 訓練、20% 驗證。

訓練好的 OSNet 對每台車輸出一個 **512 維**的特徵向量。同一台車在不同影像中的向量會很接近，不同車則會離得比較遠。 [Extractor 訓練](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Extractor/README.md)

## 追蹤器：只看外觀的配對

追蹤器維護一組 **Tracklet**（軌跡片段），每個 Tracklet 代表一台正在追蹤的車，記錄它的編號、目前的框和外觀特徵。每進來一張新影像：

1. **算相似度**：用餘弦相似度比較每個 Tracklet 和每台新偵測到的車。
2. **一對一配對**：把 $1 - \cos$ 當成成本矩陣，用**匈牙利演算法**找出總成本最小的一對一配對（scipy 的 `linear_sum_assignment`）。
3. **過濾**：配對後相似度仍低於 **0.6** 的不算數。
4. **更新**：配對成功的 Tracklet 換上新的框和特徵；沒配對到的新車，開一個新的 Tracklet。

$$
\cos(\mathbf{f}_i, \mathbf{f}_j) = \frac{\mathbf{f}_i \cdot \mathbf{f}_j}{\lVert \mathbf{f}_i \rVert\, \lVert \mathbf{f}_j \rVert}
$$

```python
def match_features(previous_features, current_features, direction_matrix, threshold=0.5):
    similarity_matrix = 1 - cdist(previous_features, current_features, 'cosine')
    cost_matrix = 1 - similarity_matrix
    cost_matrix[~direction_matrix] = 1e10          # 方向不合理的配對直接排除

    row_ind, col_ind = linear_sum_assignment(cost_matrix)   # 匈牙利演算法
    return [(r, c) for r, c in zip(row_ind, col_ind)
            if similarity_matrix[r, c] >= threshold]
```

*配對函式（簡化自原始碼，比賽設定的 threshold 是 0.6）。* [match_features 實作](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Extractor/model/feature_extractor.py#L29)

車子離開畫面的處理也很重要，不然舊的 Tracklet 會一直留著，搶走新車的配對：

- 每個 Tracklet 記錄上一步中心點的位移，用**線性預測**估計下一張的位置。如果沒配對到，而且預測位置已經超出畫面（1280×720），就視為已經離開。
- 連續 **3 張**都沒配對到的 Tracklet 也會被移除。
- 換到另一支監視器時，所有 Tracklet 重新開始。我們沒有做跨相機的比對：每支監視器的樣本本來就少，加入跨相機比對反而可能增加誤判。 [Tracklet 實作](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Tracker/tacker.py#L63)

### 方向限制：比賽版的缺口

程式裡還有一個想法：前一張往前開的車，下一張不可能突然往反方向開。我們用兩張之間的位移算出 Tracklet 的方向，如果和候選車的方向夾角超過 **120 度**，就不允許配對（上面程式中的 `direction_matrix`）。

問題是：一台**剛偵測到**的車只有一個框，還沒有位移，也就沒有方向。比賽版的程式拿它的零向量去比較，結果這個限制實際上從來沒有排除過任何配對。換句話說，比賽的成績完全來自外觀特徵配對。 [are_directions_opposite](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Tracker/tacker.py#L50) · [方向矩陣](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/inference_testset.py#L138)

這個缺口，正是後來寫專利時想解決的問題。

## 專利版：從影像直接看出方向

專利 TWM681536U 的架構和比賽版相同（偵測、特徵提取、追蹤），但多了一個**方向回歸模型**（Direction Regressor）：

- 一個從頭訓練的 CNN，輸入一張裁切下來的車輛影像，直接輸出它的**行進方向角度**（1 到 360 度）。
- 訓練資料是「車輛影像、方向角度」的配對。

這樣就算是剛出現的車，只看一張影像也能知道它朝哪個方向開，不需要等到第二張才算得出位移。

配對成本也從只看外觀，改成同時考慮外觀和方向：

$$
C_{ij} = \alpha\,\bigl(1 - \cos(\mathbf{f}_i, \mathbf{f}_j)\bigr) + \beta\, D(\Delta\theta_{ij})
$$

第一項和比賽版一樣是外觀差異。第二項 $D$ 是方向成本：方向變化 $\Delta\theta$ 越接近限制角度 $\theta_{\max}$（120 度，可以理解成一個時間間隔內車子最大可能的轉彎角度）成本越高，超過 $\theta_{\max}$ 就設為無限大，直接排除。專利中 $\alpha$ 和 $\beta$ 都設為 1。 [專利 TWM681536U](https://patents.google.com/patent/TWM681536U)

專利還整理了另外兩點：

- **適用範圍**：明確定義成 1 到 10 fps 的極低影格率影像。
- **跨相機**：如果場域有多支攝影機，訓練特徵提取器時可以加上攝影機編號，讓追蹤具備跨相機的能力。

## 試過但沒用的方法

比賽過程中也試了一些最後沒採用的方法：

**夜間轉白天。** 夜間的偵測結果明顯比白天差，我們試過用生成對抗網路（GAN）把夜間影像轉成白天風格。但轉出來的影像有不少雜訊和假影，反而干擾偵測。最後改用模型集成來提升整體準確度，不特別處理夜間。

![左邊是原始的夜間路口影像，右邊是 GAN 轉成白天風格的結果，畫面帶有明顯的雜訊和紋理假影](./images/night-to-day.jpg)

*左：原始夜間影像。右：GAN 轉換後的結果。*

**補影格。** 既然影格太少，能不能用影片插幀（video frame interpolation）在兩張之間補出中間的畫面？問題是 1 秒的間隔太長，補出來的畫面只有殘影，沒有真正的中間狀態，反而讓偵測器多框出不存在的車。

![影片插幀補出的中間畫面，路口的車輛呈現半透明的殘影](./images/interpolation.jpg)

*插幀補出的中間畫面：車輛變成半透明的殘影。* [技術報告 伍、分析與結論](https://drive.google.com/file/d/1Lzh9F76LVzpfDlPsITBbl5rvRX9_pFtB/view?usp=sharing)

這兩次失敗其實指向同一個結論：在低影格率下，與其想辦法把資料「補成」一般影片，不如設計一個本來就不依賴連續性的追蹤方法。

## AI 實驗室裡的精簡版

AI 實驗室的車輛追蹤是這套方法的精簡版：只用一個 YOLOv9-c 偵測器加上 OSNet 特徵，配對邏輯和比賽版相同（少了實際上沒有作用的方向限制），全部在瀏覽器裡執行。四個偵測器的集成和專利的方向回歸模型都沒有放進去，前者太慢，後者還沒有公開的權重。
