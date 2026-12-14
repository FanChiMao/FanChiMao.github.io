---
title: '低帧率车辆跟踪：AI CUP 2024 第二名方案与后来的专利'
description: '在每秒只有一张图像的路口监控画面里跟踪车辆。这篇整理我们在 AI CUP 2024 拿到 286 队中第 2 名的做法：模型集成的检测器、OSNet 外观特征、不靠 IoU 的跟踪器，以及后来写成专利时加入的方向回归模型。'
date: '2026-12-14'
topic: 'tracking'
tags: ['多目标跟踪', '目标检测', 'ReID', '竞赛解读']
cover: ./images/cover.png
coverAlt: '跟踪流程图：每秒一张的路口图像经过目标检测、裁剪车辆、特征提取，再由自定义跟踪器输出带有编号的车辆框'
lab: 'track'
links:
  code: 'https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking'
  report: 'https://drive.google.com/file/d/1Lzh9F76LVzpfDlPsITBbl5rvRX9_pFtB/view?usp=sharing'
  patent: 'https://patents.google.com/patent/TWM681536U'
---

2024 年春天，我和四位华硕同事以 TEAM_5045 参加 AI CUP 的“AI 驱动出行未来：跨相机多目标车辆跟踪竞赛”，最后在 286 支队伍中拿到 **第 2 名**。后来我们把跟踪方法再往前推一步，由华硕申请成实用新型专利 **TWM681536U**（2026 年 4 月公告）。这篇整理比赛时的做法、哪些常见技巧在这个题目上失效，以及专利版本改了什么。 [竞赛页面](https://tbrain.trendmicro.com.tw/Competitions/Details/33) · [技术报告](https://drive.google.com/file/d/1Lzh9F76LVzpfDlPsITBbl5rvRX9_pFtB/view?usp=sharing)

## 题目：每秒一张的监控画面

多目标跟踪（Multi-Object Tracking，MOT）要做两件事：在每一张图像里找出所有车辆，并且让同一辆车在整段视频里保持同一个编号。

这个比赛的特别之处在于**帧率**。官方提供的是路口监控的图像，大约**每秒只有一张**（1 fps）。一般视频每秒有 24 到 30 帧，前后两帧之间车子只移动一点点；到了 1 fps，车子在两张图像之间可能已经移动了大半个画面，看起来就像瞬间移动。

![上排是一般视频中相邻的两帧，车子位置几乎相同；下排是比赛数据中相邻的两张，红色轿车已经移动了很长一段距离](./images/low-fps.jpg)

*上排：一般视频的相邻两帧。下排：比赛数据的相邻两张，车辆的位移大得多。图取自技术报告。*

评分是 **IDF1 与 MOTA 相加**，满分是 2：

$$
\mathrm{MOTA} = 1 - \frac{\mathrm{FN} + \mathrm{FP} + \mathrm{IDSW}}{\mathrm{GT}}, \qquad
\mathrm{IDF1} = \frac{2\,\mathrm{IDTP}}{2\,\mathrm{IDTP} + \mathrm{IDFP} + \mathrm{IDFN}}
$$

MOTA 主要看检测准不准：漏掉的车（FN）、多框的车（FP）和编号换掉的次数（IDSW）都会扣分。IDF1 则看编号是否一路保持正确。我们在 Private Leaderboard 的分数是 **1.258840**。 [评分代码](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/common/mot_evaluator.py#L30)

## 为什么常见的跟踪器在这里失效

DeepSORT、ByteTrack 这类常用的跟踪器，核心都是**用位置来匹配**：

- **IoU 匹配**：比较前后两帧的检测框重叠多少，重叠越多越可能是同一辆车。
- **卡尔曼滤波**（Kalman Filter）：根据过去的位置和速度预测下一帧的位置，再拿预测结果去匹配。

两者都假设前后两帧之间车子移动很小。在 1 fps 的数据上，同一辆车前后两张的 IoU **大多数是 0**，怎么调参数效果都不理想。卡尔曼滤波也受监控角度、车速变化影响，在 Public 测试集上的分数反而比最简单的线性预测差。

所以我们的方向很明确：**设计一个完全不靠 IoU、只靠外观特征匹配的跟踪器**。 [技术报告 参、创新性](https://drive.google.com/file/d/1Lzh9F76LVzpfDlPsITBbl5rvRX9_pFtB/view?usp=sharing)

## 整体流程

![整体流程：每秒一张的输入图像先经过目标检测模型，裁剪出每辆车后送进特征提取模型，得到的特征再交给为低帧率设计的跟踪器，输出带有跟踪编号的结果](./images/pipeline.png)

*整体流程。图取自 GitHub repo。*

流程分成三个部分：

1. **检测器**（Detector）：在每张图像中框出所有车辆。
2. **特征提取器**（Extractor）：把每辆车裁剪下来，转成一个 512 维的外观特征向量。
3. **跟踪器**（Tracker）：比较前后两张的特征，决定哪辆车是哪辆，给每辆车一个跟踪编号。

## 检测器：四个模型的集成

检测器的质量直接决定 MOTA，所以我们没有只用一个模型，而是把四个 YOLO 模型的结果合在一起：

**集成的四个检测器**

| 模型 | 训练数据 | 集成权重 |
| --- | --- | --- |
| YOLOv9-c（0902） | 官方训练集，留 0902 开头的图像做验证 | 0.80 |
| YOLOv9-c（1016） | 官方训练集，留 1016 开头的图像做验证 | 0.76 |
| YOLOv8-x | 官方训练集，加上 BDD100K 和 UA-DETRACE | 0.75 |
| YOLOv8-World | 不训练，直接用预训练模型，输入文字“car”和“bus” | 0.70 |

两个 YOLOv9-c 用不同日期的图像做验证，看到的数据分布略有不同。YOLOv8-x 多看了两个公开的车辆数据集。YOLOv8-World 是开放词汇（open-vocabulary）的检测模型，可以直接输入想找的物体名称，不需要额外训练，用来补其他模型漏掉的车。 [Detector 记录](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Detector/README.md)

四个模型的框用 **Weighted Boxes Fusion（WBF）** 合并。和只留下最高分框的 NMS 不同，WBF 把重叠（IoU 超过 0.5）的框按照置信度加权平均：

$$
x_{\text{fused}} = \frac{\sum_i c_i\, x_i}{\sum_i c_i}
$$

其中 $x_i$ 是第 $i$ 个框的坐标，$c_i$ 是它的置信度（再乘上该模型的集成权重）。每个模型各自的位置误差，平均之后会互相抵消一部分。 [WBF 实现](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Detector/ensemble_detector.py#L69)

集成的代价是速度。在单张 RTX 2070（8 GB）上跑完整个测试集：

**模型数量与推理时间**

| 检测器 | 时间 |
| --- | --- |
| 1 个（YOLOv9-c） | 约 45 分钟 |
| 2 个（+ YOLOv8-x） | 约 1 小时 |
| 3 个（+ YOLOv8-World） | 约 2 小时 |
| 4 个（+ 第二个 YOLOv9-c） | 约 2.5 小时 |

比赛追求分数所以用了四个；实际部署时可以按需求在速度和准确度之间取舍。 [README 推理时间](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking#-quick-inference)

## 特征提取器：用 OSNet 认车

既然不能靠位置，就只能靠“这辆车长什么样子”来认车。这是**重识别**（Re-Identification，ReID）的问题。

我们用 **OSNet**（Omni-Scale Network）作为特征提取器。它原本是为行人 ReID 设计的，特点是在同一层里同时看多种尺度的特征：小尺度看车灯、车牌附近的细节，大尺度看车型和颜色。我们从一个用大量道路车辆训练过的预训练模型开始，再用比赛数据微调：

- 按照官方标注的跟踪编号，把每辆车从所有图像中裁剪出来，同一辆车放在同一个文件夹，当作同一个类别。
- 随机取 80% 训练、20% 验证。

训练好的 OSNet 对每辆车输出一个 **512 维**的特征向量。同一辆车在不同图像中的向量会很接近，不同车则会离得比较远。 [Extractor 训练](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Extractor/README.md)

## 跟踪器：只看外观的匹配

跟踪器维护一组 **Tracklet**（轨迹片段），每个 Tracklet 代表一辆正在跟踪的车，记录它的编号、当前的框和外观特征。每进来一张新图像：

1. **算相似度**：用余弦相似度比较每个 Tracklet 和每辆新检测到的车。
2. **一对一匹配**：把 $1 - \cos$ 当成代价矩阵，用**匈牙利算法**找出总代价最小的一对一匹配（scipy 的 `linear_sum_assignment`）。
3. **过滤**：匹配后相似度仍低于 **0.6** 的不算数。
4. **更新**：匹配成功的 Tracklet 换上新的框和特征；没匹配到的新车，开一个新的 Tracklet。

$$
\cos(\mathbf{f}_i, \mathbf{f}_j) = \frac{\mathbf{f}_i \cdot \mathbf{f}_j}{\lVert \mathbf{f}_i \rVert\, \lVert \mathbf{f}_j \rVert}
$$

```python
def match_features(previous_features, current_features, direction_matrix, threshold=0.5):
    similarity_matrix = 1 - cdist(previous_features, current_features, 'cosine')
    cost_matrix = 1 - similarity_matrix
    cost_matrix[~direction_matrix] = 1e10          # 方向不合理的匹配直接排除

    row_ind, col_ind = linear_sum_assignment(cost_matrix)   # 匈牙利算法
    return [(r, c) for r, c in zip(row_ind, col_ind)
            if similarity_matrix[r, c] >= threshold]
```

*匹配函数（简化自源代码，比赛设置的 threshold 是 0.6）。* [match_features 实现](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Extractor/model/feature_extractor.py#L29)

车子离开画面的处理也很重要，不然旧的 Tracklet 会一直留着，抢走新车的匹配：

- 每个 Tracklet 记录上一步中心点的位移，用**线性预测**估计下一张的位置。如果没匹配到，而且预测位置已经超出画面（1280×720），就视为已经离开。
- 连续 **3 张**都没匹配到的 Tracklet 也会被移除。
- 换到另一个监控摄像头时，所有 Tracklet 重新开始。我们没有做跨相机的比对：每个摄像头的样本本来就少，加入跨相机比对反而可能增加误判。 [Tracklet 实现](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Tracker/tacker.py#L63)

### 方向限制：比赛版的缺口

代码里还有一个想法：前一张往前开的车，下一张不可能突然往反方向开。我们用两张之间的位移算出 Tracklet 的方向，如果和候选车的方向夹角超过 **120 度**，就不允许匹配（上面代码中的 `direction_matrix`）。

问题是：一辆**刚检测到**的车只有一个框，还没有位移，也就没有方向。比赛版的代码拿它的零向量去比较，结果这个限制实际上从来没有排除过任何匹配。换句话说，比赛的成绩完全来自外观特征匹配。 [are_directions_opposite](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Tracker/tacker.py#L50) · [方向矩阵](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/inference_testset.py#L138)

这个缺口，正是后来写专利时想解决的问题。

## 专利版：从图像直接看出方向

专利 TWM681536U 的架构和比赛版相同（检测、特征提取、跟踪），但多了一个**方向回归模型**（Direction Regressor）：

- 一个从头训练的 CNN，输入一张裁剪下来的车辆图像，直接输出它的**行进方向角度**（1 到 360 度）。
- 训练数据是“车辆图像、方向角度”的配对。

这样就算是刚出现的车，只看一张图像也能知道它朝哪个方向开，不需要等到第二张才算得出位移。

匹配代价也从只看外观，改成同时考虑外观和方向：

$$
C_{ij} = \alpha\,\bigl(1 - \cos(\mathbf{f}_i, \mathbf{f}_j)\bigr) + \beta\, D(\Delta\theta_{ij})
$$

第一项和比赛版一样是外观差异。第二项 $D$ 是方向代价：方向变化 $\Delta\theta$ 越接近限制角度 $\theta_{\max}$（120 度，可以理解成一个时间间隔内车子最大可能的转弯角度）代价越高，超过 $\theta_{\max}$ 就设为无穷大，直接排除。专利中 $\alpha$ 和 $\beta$ 都设为 1。 [专利 TWM681536U](https://patents.google.com/patent/TWM681536U)

专利还整理了另外两点：

- **适用范围**：明确定义成 1 到 10 fps 的极低帧率图像。
- **跨相机**：如果场地有多个摄像头，训练特征提取器时可以加上摄像头编号，让跟踪具备跨相机的能力。

## 试过但没用的方法

比赛过程中也试了一些最后没采用的方法：

**夜间转白天。** 夜间的检测结果明显比白天差，我们试过用生成对抗网络（GAN）把夜间图像转成白天风格。但转出来的图像有不少噪声和伪影，反而干扰检测。最后改用模型集成来提升整体准确度，不特别处理夜间。

![左边是原始的夜间路口图像，右边是 GAN 转成白天风格的结果，画面带有明显的噪声和纹理伪影](./images/night-to-day.jpg)

*左：原始夜间图像。右：GAN 转换后的结果。*

**补帧。** 既然帧太少，能不能用视频插帧（video frame interpolation）在两张之间补出中间的画面？问题是 1 秒的间隔太长，补出来的画面只有残影，没有真正的中间状态，反而让检测器多框出不存在的车。

![视频插帧补出的中间画面，路口的车辆呈现半透明的残影](./images/interpolation.jpg)

*插帧补出的中间画面：车辆变成半透明的残影。* [技术报告 伍、分析与结论](https://drive.google.com/file/d/1Lzh9F76LVzpfDlPsITBbl5rvRX9_pFtB/view?usp=sharing)

这两次失败其实指向同一个结论：在低帧率下，与其想办法把数据“补成”一般视频，不如设计一个本来就不依赖连续性的跟踪方法。

## AI 实验室里的精简版

AI 实验室的车辆跟踪是这套方法的精简版：只用一个 YOLOv9-c 检测器加上 OSNet 特征，匹配逻辑和比赛版相同（少了实际上没有作用的方向限制），全部在浏览器里运行。四个检测器的集成和专利的方向回归模型都没有放进去，前者太慢，后者还没有公开的权重。
