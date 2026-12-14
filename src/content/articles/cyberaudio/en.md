---
title: 'CyberAudio: Separated Tracks and Sheet Music from Any Song'
description: 'Our 3rd-place entry at Intel DevCup 2022 splits any song into vocals, drums, bass and other instruments, then transcribes them to MIDI and sheet music. A look at the Open-Unmix separation model, the Basic Pitch transcription model, and running both fast on a laptop CPU with OpenVINO.'
date: '2026-12-14'
topic: 'audio'
lab: 'music'
tags: ['Source Separation', 'Music Transcription', 'OpenVINO', 'Competition']
cover: ./images/cover.png
coverAlt: 'CyberAudio architecture: a song waveform goes through a source separation model into vocals, drums, bass and other, then a transcription model produces MIDI and sheet music'
links:
  code: 'https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup'
---

In 2022, five ASUS colleagues and I formed team CyberAudio for Intel's DevCup and placed **3rd of 60 teams**. We built a "digital audio system": give it a song, and it pulls the instruments apart and turns the part you pick into MIDI and sheet music. This article covers the two models behind it and how we got them running on a CPU. [DevCup page](https://makerpro.cc/intel-devcup/)

## The problem

Several of us play instruments. Hearing a song we like, we often want to play it ourselves, and two things get in the way:

- **You cannot hear one instrument clearly.** Pop songs stack many instruments and effects, so picking out the bass line or an accompaniment and writing it down is hard.
- **New songs have no sheet music.** Self-learners wait for someone else to transcribe and upload it. Hits are covered; less popular songs often are not.

So the goal was: **give it a song, split out each instrument automatically, and turn the track you want to practise into sheet music**.

## Two stages

![CyberAudio architecture: the song waveform goes into the source separation model (MSS) and splits into Vocal, Drums, Bass and Other; the chosen track goes into the transcription model (MT), which produces MIDI and then sheet music](./images/pipeline.png)

*The two-stage architecture. Figure from our final report.*

1. **Music source separation** (MSS): split the song into vocals, drums, bass and other.
2. **Music transcription** (MT): turn a separated track into MIDI, meaning the pitch, start and end of every note.

From the MIDI we render the score and play it along with the separated backing track. [run_convert.py](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/run_convert.py)

## Stage one: separation with Open-Unmix

We compared several separation models and chose **Open-Unmix** (UMX-L). It ranked 8th on the MUSDB18 leaderboard, ships pretrained weights, and we managed to convert it to ONNX so OpenVINO could run it.

Open-Unmix works in the **frequency domain**:

1. **To the frequency domain**: a short-time Fourier transform (STFT) turns the 44.1 kHz audio into a spectrogram, with a 4096-sample window and a 1024-sample hop; its magnitude is $|X|$.
2. **One estimate per source**: four separate models (vocals, drums, bass, other) each estimate their own spectrogram $\hat{Y}_j$ from the mix.
3. **Share out the energy**: a Wiener filter splits every time-frequency point of the mix in proportion to each source's estimated energy, in essence a soft mask:

$$
\hat{S}_j(t, f) = \frac{\hat{Y}_j(t, f)^2}{\sum_k \hat{Y}_k(t, f)^2}\; X(t, f)
$$

4. **Back to the time domain**: an inverse STFT (iSTFT) per source gives the separated audio.

Because the four masks add up to 1, the four tracks sum back to the original mix; nothing is invented or lost. [Separator code](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_source_separation/umx_openvino/umx_openvino.py#L76)

Traditional separation also masks the spectrogram, but with hand-designed rules and limited results. A deep model learns from large amounts of multitrack data what a voice's spectrum looks like, and separates more cleanly.

## Stage two: MIDI with Basic Pitch

For transcription we tried traditional and deep-learning methods and chose Spotify's **Basic Pitch**. It has not been ranked against others on MusicNet, but in our tests its MIDI was very faithful, and it converts to ONNX.

Basic Pitch does not take an ordinary spectrogram but a **constant-Q transform** (CQT), whose frequency axis is logarithmic:

$$
f_k = f_{\min} \cdot 2^{\,k / b}
$$

Here $f_{\min}$ is the lowest frequency (the piano's lowest note, 27.5 Hz) and $b$ the number of bins per octave. This matches how music works: each octave doubles the frequency, and every semitone of equal temperament gets the same number of bins. Basic Pitch uses 3 bins per semitone, enough to show small pitch shifts such as bends and slides.

After the CQT, Basic Pitch lines up the **harmonics**: besides its fundamental, a note has overtones at 2, 3 and more times its frequency. Shifting copies of the spectrogram by those ratios and stacking them puts a note's fundamental and overtones in the same place, so a few small convolution layers can tell the pitch.

The model outputs three maps, **note onsets**, **note activity** and a **fine pitch contour**, which thresholds turn into MIDI notes: 0.5 for onsets, 0.3 for activity, and a minimum note length of 58 ms. [Transcription settings](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_transcription/basic_pitch/openvino_inference.py#L38) · [Constants](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_transcription/basic_pitch/constants.py)

Traditional transcription estimates pitch from prior knowledge of fundamentals and overtones, then uses a hidden Markov model (HMM) and the Viterbi algorithm to find the most likely note sequence. It leans heavily on its assumptions, drifts when the instrument or timbre changes, and is slower.

## Running on a CPU with OpenVINO

Both models were meant for GPU inference. A focus of the competition was deploying models on ordinary computers with Intel's **OpenVINO**, so we converted them to ONNX and ran them on the CPU with OpenVINO.

The main worry in any conversion is drifting results. We compared OpenVINO's separation output with the original PyTorch output point by point: the difference stays within $10^{-6}$, effectively identical. [Accuracy check](https://github.com/FanChiMao/Competition-2022-OpenVINO-Devcup/blob/main/music_source_separation/umx_openvino/umx_openvino.py#L214)

Speed on a laptop (Intel Core i7-11370H):

**One song of about 4 minutes**

| Stage | Model | Time | benchmark_app throughput |
| --- | --- | --- | --- |
| Separation | Open-Unmix | about 1.5 min | 29.46 FPS |
| Transcription | Basic Pitch | under 1 min | 17.22 FPS |

No GPU needed: an ordinary laptop handles a song in a few minutes.

## The result: a web interface

We wrapped both stages in a web interface:

- **Home**: the landing page; press "START NOW".
- **Transpose**: pick an mp3 and the parts to transcribe (vocals, bass, drums; "other" is always included), then press Transform.
- **Your Library**: the processed songs. Open one to view the score, switch between parts, and play the MIDI with the backing track.

![CyberAudio's home page: a piano keyboard in the background, the line ALL SHEETS CAN BE SHOWN TO YOU WITH JUST ONE SONG, and a START NOW button](./images/home.jpg)

*The home page.*

![CyberAudio's score page: the transcribed piano score in the middle and playback controls below](./images/score.jpg)

*The score page, with playback below.*

## Takeaways

**When choosing a model, deployability matters as much as accuracy.** We looked at separation models such as D3Net and Wave-U-Net. Open-Unmix was not top of the leaderboard, but it had pretrained weights, converted to ONNX and ran fast enough on a CPU. The goal was a system people could actually use, and that outweighed a fraction of a point.

**Separation and transcription work together.** Transcribing a full mix, notes from different instruments blur together; separate first, and the transcription model faces a single part. The separated tracks double as practice backing tracks.

MIDI also opens up more: transposing, rhythm games and style transfer can all build on this split-then-transcribe pipeline.
