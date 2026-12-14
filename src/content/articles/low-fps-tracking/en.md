---
title: 'Low-Frame-Rate Vehicle Tracking: Our 2nd-Place AI CUP 2024 Solution and the Patent After It'
description: 'Tracking cars in traffic-camera footage that has one frame per second. How our team placed 2nd of 286 at AI CUP 2024: an ensemble of detectors, OSNet appearance features, a tracker that never uses IoU, and the direction regressor we added when the method became a patent.'
date: '2026-12-14'
topic: 'tracking'
tags: ['Multi-Object Tracking', 'Object Detection', 'ReID', 'Competition']
cover: ./images/cover.png
coverAlt: 'Tracking pipeline: one-frame-per-second intersection images go through object detection, car crops and feature extraction, then a custom tracker outputs numbered boxes'
lab: 'track'
links:
  code: 'https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking'
  report: 'https://drive.google.com/file/d/1QTJYdmQ3_8ppwGKZ8fVVssbLCv1NZZKb/view?usp=sharing'
  patent: 'https://patents.google.com/patent/TWM681536U'
---

In spring 2024, four ASUS colleagues and I entered AI CUP's "AI-Driven Future Mobility: Cross-Camera Multi-Object Vehicle Tracking" competition as TEAM_5045, and finished **2nd of 286 teams**. We later took the tracking method one step further, and ASUS filed it as Taiwan utility model patent **TWM681536U** (published April 2026). This article covers what we did in the competition, which common techniques broke down on this task, and what the patent changed. [Competition page](https://tbrain.trendmicro.com.tw/Competitions/Details/33) · [Report](https://drive.google.com/file/d/1QTJYdmQ3_8ppwGKZ8fVVssbLCv1NZZKb/view?usp=sharing)

## The task: one frame per second

Multi-object tracking (MOT) has two jobs: find every car in every frame, and keep the same number on the same car for the whole video.

What made this competition unusual was the **frame rate**. The data came from intersection cameras at roughly **one frame per second** (1 fps). Ordinary video has 24 to 30 frames a second, so a car barely moves between two frames. At 1 fps a car can cross half the picture between frames, as if it teleported.

![Top row: two neighbouring frames of ordinary video, with the car in almost the same place. Bottom row: two neighbouring frames of the competition data, where the red car has moved a long way](./images/low-fps.jpg)

*Top: neighbouring frames of ordinary video. Bottom: neighbouring frames of the competition data, with much larger motion. Figure from the report.*

The score is **IDF1 plus MOTA**, out of 2:

$$
\mathrm{MOTA} = 1 - \frac{\mathrm{FN} + \mathrm{FP} + \mathrm{IDSW}}{\mathrm{GT}}, \qquad
\mathrm{IDF1} = \frac{2\,\mathrm{IDTP}}{2\,\mathrm{IDTP} + \mathrm{IDFP} + \mathrm{IDFN}}
$$

MOTA is mostly about detection: missed cars (FN), extra boxes (FP) and identity switches (IDSW) all cost points. IDF1 asks whether each car keeps the right number throughout. Our private leaderboard score was **1.258840**. [Scoring code](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/common/mot_evaluator.py#L30)

## Why common trackers fail here

Popular trackers such as DeepSORT and ByteTrack **match by position**:

- **IoU matching**: compare how much the boxes in two frames overlap; more overlap means more likely the same car.
- **Kalman filter**: predict the next position from past position and velocity, then match against the prediction.

Both assume small motion between frames. On 1 fps data, the IoU of the same car across two frames is **0 most of the time**, and no amount of parameter tuning helped. The Kalman filter also suffered from camera angles and changing speeds; on the public test set it scored worse than the simplest linear prediction.

So the direction was clear: **build a tracker that never uses IoU and matches on appearance alone**. [Report §3 Innovation](https://drive.google.com/file/d/1QTJYdmQ3_8ppwGKZ8fVVssbLCv1NZZKb/view?usp=sharing)

## The pipeline

![Pipeline: one-frame-per-second input goes through the object detector, each car is cropped and passed to the feature extractor, and the features go to a tracker designed for low frame rates, which outputs boxes with track IDs](./images/pipeline.png)

*The pipeline. Figure from the GitHub repo.*

It has three parts:

1. **Detector**: box every car in each frame.
2. **Extractor**: crop each car and turn it into a 512-dimensional appearance vector.
3. **Tracker**: compare features across frames, decide which car is which, and give each one a track ID.

## Detector: an ensemble of four

Detection quality drives MOTA, so instead of one model we merged the output of four YOLO models:

**The four detectors**

| Model | Training data | Ensemble weight |
| --- | --- | --- |
| YOLOv9-c (0902) | Official training set, images starting with 0902 held out for validation | 0.80 |
| YOLOv9-c (1016) | Official training set, images starting with 1016 held out for validation | 0.76 |
| YOLOv8-x | Official training set plus BDD100K and UA-DETRACE | 0.75 |
| YOLOv8-World | No training; the pretrained model prompted with "car" and "bus" | 0.70 |

The two YOLOv9-c models were validated on different days, so they saw slightly different data. YOLOv8-x saw two extra public vehicle datasets. YOLOv8-World is an open-vocabulary detector: you name what to find and it needs no training, which helps catch cars the others miss. [Detector notes](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Detector/README.md)

The four sets of boxes are merged with **Weighted Boxes Fusion (WBF)**. Unlike NMS, which keeps only the top-scoring box, WBF averages overlapping boxes (IoU above 0.5), weighted by confidence:

$$
x_{\text{fused}} = \frac{\sum_i c_i\, x_i}{\sum_i c_i}
$$

Here $x_i$ is a coordinate of the $i$-th box and $c_i$ its confidence (times its model's ensemble weight). Each model's position errors partly cancel out in the average. [WBF code](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Detector/ensemble_detector.py#L69)

The price of an ensemble is speed. Running the full test set on one RTX 2070 (8 GB):

**Detectors and inference time**

| Detectors | Time |
| --- | --- |
| 1 (YOLOv9-c) | about 45 min |
| 2 (+ YOLOv8-x) | about 1 h |
| 3 (+ YOLOv8-World) | about 2 h |
| 4 (+ second YOLOv9-c) | about 2.5 h |

The competition rewards score, so we used all four; a real deployment can trade accuracy for speed as needed. [README timings](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking#-quick-inference)

## Extractor: recognising cars with OSNet

Without position, the only way to tell cars apart is what they look like. That is **re-identification** (ReID).

We used **OSNet** (Omni-Scale Network) as the extractor. It was designed for person ReID, and each layer looks at several scales at once: small scales for details around lights and plates, large scales for body shape and colour. We started from a model pretrained on a large amount of road vehicles and fine-tuned it on the competition data:

- Using the official track IDs, crop every car from every frame and put all crops of one car in one folder, as one class.
- A random 80% for training and 20% for validation.

The trained OSNet gives each car a **512-dimensional** vector. Crops of the same car land close together; different cars land further apart. [Extractor training](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Extractor/README.md)

## Tracker: matching on appearance only

The tracker keeps a set of **tracklets**, one per car being tracked, each holding an ID, the current box and an appearance feature. For each new frame:

1. **Similarity**: compare every tracklet with every new detection by cosine similarity.
2. **One-to-one matching**: use $1 - \cos$ as a cost matrix and find the cheapest one-to-one assignment with the **Hungarian algorithm** (scipy's `linear_sum_assignment`).
3. **Filter**: drop pairs whose similarity is still below **0.6**.
4. **Update**: a matched tracklet takes the new box and feature; an unmatched new car starts a new tracklet.

$$
\cos(\mathbf{f}_i, \mathbf{f}_j) = \frac{\mathbf{f}_i \cdot \mathbf{f}_j}{\lVert \mathbf{f}_i \rVert\, \lVert \mathbf{f}_j \rVert}
$$

```python
def match_features(previous_features, current_features, direction_matrix, threshold=0.5):
    similarity_matrix = 1 - cdist(previous_features, current_features, 'cosine')
    cost_matrix = 1 - similarity_matrix
    cost_matrix[~direction_matrix] = 1e10          # rule out implausible directions

    row_ind, col_ind = linear_sum_assignment(cost_matrix)   # Hungarian algorithm
    return [(r, c) for r, c in zip(row_ind, col_ind)
            if similarity_matrix[r, c] >= threshold]
```

*The matching function (simplified from the source; the competition setting uses threshold 0.6).* [match_features code](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Extractor/model/feature_extractor.py#L29)

Handling cars that leave matters too, or stale tracklets would linger and steal matches from new cars:

- Each tracklet remembers how far its centre moved last step and makes a **linear guess** of the next position. If it goes unmatched and the guess is outside the picture (1280×720), the car is treated as gone.
- A tracklet unmatched for **3 frames** in a row is removed as well.
- When the footage switches to another camera, all tracklets start over. We did not match across cameras: each camera has few samples per car, and cross-camera matching would likely add more errors than it fixed. [Tracklet code](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Tracker/tacker.py#L63)

### The direction limit: a gap in the competition version

The code has one more idea: a car driving forward in one frame cannot suddenly drive the opposite way in the next. We computed each tracklet's direction from its motion between frames, and refused a match if the candidate's direction differed by more than **120 degrees** (the `direction_matrix` above).

The catch: a car that was **just detected** has only one box, so no motion and no direction. The competition code compared it as a zero vector, so in practice this limit never ruled out a single pair. In other words, the competition result came entirely from appearance matching. [are_directions_opposite](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/Tracker/tacker.py#L50) · [Direction matrix](https://github.com/FanChiMao/Competition-2024-PyTorch-Tracking/blob/main/inference_testset.py#L138)

That gap is exactly what the patent set out to close.

## The patent: reading direction from the image

Patent TWM681536U keeps the same structure (detect, extract features, track) and adds a **direction regressor**:

- A CNN trained from scratch that takes one car crop and outputs its **heading angle** (1 to 360 degrees).
- Trained on pairs of car images and heading angles.

So even a car that has just appeared has a direction from a single image, with no need to wait for a second frame to measure its motion.

The matching cost now weighs appearance and direction together:

$$
C_{ij} = \alpha\,\bigl(1 - \cos(\mathbf{f}_i, \mathbf{f}_j)\bigr) + \beta\, D(\Delta\theta_{ij})
$$

The first term is the same appearance difference as before. The second, $D$, is a direction cost: the closer the heading change $\Delta\theta$ gets to the limit $\theta_{\max}$ (120 degrees, the sharpest turn a car can plausibly make in one frame interval), the higher the cost, and beyond $\theta_{\max}$ it is infinite, ruling the pair out. The patent sets both $\alpha$ and $\beta$ to 1. [Patent TWM681536U](https://patents.google.com/patent/TWM681536U)

The patent also spells out two more points:

- **Scope**: very low frame rate footage, defined as 1 to 10 fps.
- **Across cameras**: with several cameras on site, camera IDs can be added when training the extractor, giving the tracker cross-camera ability.

## What we tried that did not work

Some ideas did not make it into the final solution:

**Night to day.** Detection was clearly worse at night, so we tried a GAN that turns night images into daytime style. The results carried a lot of noise and artefacts that hurt detection instead. We dropped it and relied on the ensemble to raise accuracy overall.

![Left: the original night-time intersection. Right: the GAN's daytime version, with obvious noise and texture artefacts](./images/night-to-day.jpg)

*Left: the original night image. Right: after the GAN.*

**Filling in frames.** With too few frames, could video frame interpolation synthesise the ones in between? A one-second gap is too long: the in-between frames were just ghosts with no real intermediate state, and they made the detector box cars that were not there.

![An interpolated in-between frame where the cars at the intersection appear as translucent ghosts](./images/interpolation.jpg)

*An interpolated frame: the cars turn into translucent ghosts.* [Report §5 Analysis and Conclusion](https://drive.google.com/file/d/1QTJYdmQ3_8ppwGKZ8fVVssbLCv1NZZKb/view?usp=sharing)

Both failures point to the same lesson: at low frame rates, rather than trying to turn the data back into ordinary video, design a tracker that never depended on continuity in the first place.

## The slimmed-down version in AI Lab

Vehicle tracking in AI Lab is a slimmed-down version of this method: one YOLOv9-c detector plus OSNet features, with the same matching as the competition version (minus the direction limit that had no effect), all running in your browser. The four-detector ensemble and the patent's direction regressor are not included: the first is too slow, and the second has no public weights yet.
