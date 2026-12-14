---
title: 'Teaching a Computer to Watch Badminton: A Chain of Video Models, One Shot at a Time'
description: 'AI CUP 2023 asked for the time, hitter, shot type and shuttlecock position of every shot in badminton match videos. How we turned a video summarization model into a hit detector, chained it with TrackNetV2, YOLOv8 and MVD, and what we ran out of time to integrate.'
date: '2026-12-14'
topic: 'video'
tags: ['Video Understanding', 'Action Recognition', 'Object Detection', 'Competition']
cover: ./images/cover.png
coverAlt: 'Pipeline: the match video goes to MVD, a video summarization model and TrackNetV2; YOLOv8 then detects the players, OpenPose estimates pose and YOLOv8 classifies the stroke'
links:
  code: 'https://github.com/FanChiMao/Competition-2023-PyTorch-Badminton'
  report: 'https://drive.google.com/file/d/1bBWmC9laZLcsNunM-4R0B0-r_z41eIDL/view?usp=sharing'
---

In spring 2023, four friends and I entered AI CUP's "Teaching Computers to Watch Badminton" competition as TEAM_2970. Of 439 teams, we placed 18th on the private leaderboard and made the top-25% award list. This article covers how we split a task with many output fields into several models that each do one job. [Competition page](https://aidea-web.tw/topic/cbea66cc-a993-4be8-933d-1aa9779001f8) · [Report (Chinese)](https://drive.google.com/file/d/1bBWmC9laZLcsNunM-4R0B0-r_z41eIDL/view?usp=sharing)

## The task: a full table row for every shot

The data is broadcast footage of badminton matches, one rally per clip. For **every shot** in a clip, you predict a whole row:

- **When**: the frame where the shot happens.
- **Who**: player A (far side) or B (near side).
- **How**: a round-the-head shot or not, forehand or backhand.
- **The shuttle**: hit above or below the net, landing position, shot type.
- **Positions**: where the hitter and the defender stand.
- **Result**: who wins the rally.

There are 9 shot types: short serve, long serve, clear, drive, smash, net shot, drop, lob and push.

One scoring rule matters above all: **if the number of shots in a clip is wrong, none of the other fields score**. So the heart of the task is finding every shot correctly. We missed this rule at first and spent a lot of time on the later fields, which became one of our lessons.

## The approach: one model per field

With this many fields, no single model can predict them all. We let each model do one job and assembled the table at the end:

![Pipeline: from the input video, MVD predicts shot types, a video summarization model finds hit frames and TrackNetV2 finds the shuttle; hit frames then go to YOLOv8 for player detection, OpenPose for pose and YOLOv8 for stroke classification](./images/pipeline.png)

*The pipeline. Figure from the GitHub repo.*

**What each model handles**

| Model | Task | Input | Fields |
| --- | --- | --- | --- |
| DSNet | Video summarization | Video | Hit frames |
| TrackNetV2 | Trajectory detection | Video | Shuttle position |
| MVD | Action recognition | Video clips | Shot type |
| YOLOv8 detection | Object detection | Hit frame | Positions of A and B |
| YOLOv8 classification | Image classification | Hitter crop | Round-the-head, backhand |

The first three models watch video; the rest only look at the single hit frame. [Model roles](https://github.com/FanChiMao/Competition-2023-PyTorch-Badminton#each-model-purpose)

## Finding hit frames with a video summarization model

The official baseline tracks the shuttle's y coordinate and looks for peaks in the trajectory. When we tried it, results were unstable and there were too many parameters to tune; a setting that worked on one clip failed on the next.

So we looked at it differently. A **video summarization** model scores how important each frame is, to pick the parts worth watching. Define "important" as "a shot is happening", and it becomes a hit detector.

We used **DSNet**, trained like this:

1. **Labels**: from the official annotations, mark hit frames as 1 and the rest as 0. A shot is a motion, not a single frame, so the **2 frames before and after** each hit are marked 1 as well.
2. **Training**: DSNet outputs a score between 0 and 1 for each frame, the likelihood that a shot is happening.
3. **Peaks**: run `find_peaks` on the score curve, with a height of at least 0.3 and peaks at least 15 frames apart. Each peak is one shot. [Labelling](https://github.com/FanChiMao/Competition-2023-PyTorch-Badminton/blob/main/DSNet_hit_frame_prediction/src/preprocess_raw.py#L27) · [find_peaks settings](https://github.com/FanChiMao/Competition-2023-PyTorch-Badminton/blob/main/DSNet_hit_frame_prediction/src/infer.py#L56)

![DSNet predictions on two clips: the black line is the per-frame hit score, blue dots are the true hit frames and red dots the detected peaks. The short rally on the left has 2 shots and the long one on the right has 22; both counts are predicted correctly](./images/dsnet.png)

*Black: DSNet's score. Blue: annotated hit frames. Red: detected peaks. Left: a 2-shot rally; right: a 22-shot rally, both counted correctly.*

Data cleaning mattered too: the training set included some clips that were not broadcast views (courtside angles, for example), and we left those out of DSNet's training data.

In our report, we noted this as the main way we differed from other teams: shots are timed by a learned model, not by peaks in the shuttle's trajectory. [Report §3](https://drive.google.com/file/d/1bBWmC9laZLcsNunM-4R0B0-r_z41eIDL/view?usp=sharing)

## Where is the shuttle: TrackNetV2

In broadcast footage the shuttlecock is tiny. We tried detecting it with YOLOv8, but once the frame is resized to the model's input, the shuttle shrinks to a pixel or two and its boxes all but vanish. It was very hard to learn.

So the shuttle's position comes from **TrackNetV2**, provided by the organisers. It looks at several consecutive frames and outputs a heatmap of the shuttle's position, which copes far better with small, fast objects than single-frame detection. For each frame it reports whether the shuttle is visible and its x and y.

## Who hits and how: YOLOv8

Once the hit frames are known, the remaining fields are worked out on those frames:

- **Player detection**: from about 20 training clips, take the frames 5 and 10 before and after each hit, label the far player A and the near player B in Labelme, and train a YOLOv8 detector.
- **The hitter**: compare each player's distance to the shuttle; **the closer one is the hitter**. Players alternate, so if two shots in a row come out as the same player, the second is treated as a mistake and skipped.
- **Stroke**: with the trained player detector, crop the hitter at the hit frames of 800 training clips, sort the crops by their labels, and train two YOLOv8 classifiers: round-the-head or not, forehand or backhand. [Hitter rule](https://github.com/FanChiMao/Competition-2023-PyTorch-Badminton/blob/main/main_predict.py#L74)

![YOLOv8 detects both players in a broadcast frame, with a red box on the far player and one on the near player](./images/players.jpg)

*YOLOv8 player detection. Figure from the report.*

## Shot type: MVD and video clips

Telling a smash from a drop takes the whole stroke, not one frame, so we used a video model, **MVD** (Masked Video Distillation), built on VideoMAE:

1. Train two ViT-B teachers, one on single images and one on video.
2. Distil both into a smaller ViT-S student, and run inference with the student.

Training data is clips cut around each hit:

- **Positives**: 7 frames before to 8 frames after the hit, 16 frames, labelled with that shot's type.
- **Negatives**: if every training clip contained a shot, the model would learn to see shots everywhere, so we also cut "no shot" clips from the frames before the first hit.
- **Classes**: the 9 shot types plus "none", 10 in all.

In the integrated code, shot type ended up coming from YOLOv8 classifiers on the hitter crop, with one model for the serve and one for the shots after it (a serve can only be short or long). [MVD training](https://drive.google.com/file/d/1bBWmC9laZLcsNunM-4R0B0-r_z41eIDL/view?usp=sharing) · [Shot type](https://github.com/FanChiMao/Competition-2023-PyTorch-Badminton/blob/main/main_predict.py#L89)

## What did not make it in

Some models were trained but never wired into the submission for lack of time:

- **Court and net segmentation**: YOLOv8 segmentation of the court and net, meant to tell whether a shot was above the net and whether it landed in.
- **OpenPose**: meant to find each player's toe position.

In the submission those fields used fixed defaults. By the time we noticed that a wrong shot count zeroes everything after it, we judged these fields had little effect on the score and left them out.

## Takeaways

**Many models cost time.** Only YOLOv8 runs in real time; each of the others needs an hour or more for the 400 test clips. A real deployment would need simpler tasks, smaller models, or several small models running in parallel.

**Read the scoring rules first.** Shot detection carried most of the score, and we spent a lot of time on fields that barely counted. In the report we also suggested scoring shot events by precision and recall, to avoid both "a wrong count wipes out everything" and "a right count earns points for whatever follows".

**Reframe the problem.** Shot detection looks like trajectory analysis. Recast as "find the most important frames in a video", it can borrow an off-the-shelf model from video summarization.
