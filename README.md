# GRAV-FLIP DASH

A one-tap gravity-flip action game built with Phaser 3 for YouTube Playables.

**Play:** https://sin1234567.github.io/grav-flip-dash/

![GRAV-FLIP DASH gameplay](screenshot.png)

## About the game

Your runner dashes forward on its own. Tap, click, or press SPACE to flip
gravity between the floor and the ceiling, dodge the spikes, collect
crystals, and reach the goal gate. Each stage uses a different spike
pattern — including moving spikes — and the runner gets faster as stages
advance. Your best score is saved between sessions.

## Features

- One-button gameplay: tap / click / SPACE / ↑ / W to flip gravity
- 4 stage patterns that loop with increasing speed, including moving spikes
- Crystals to collect (+100) and a goal bonus (+300)
- Afterimage trail effect and synthesized sound effects (no audio files)
- Retry in place or return to the title screen after a crash
- English / Japanese UI based on the YouTube language setting
- Responsive layout for portrait, landscape, and square screens

## How to play

1. Press START (or SPACE) on the title screen.
2. The runner moves forward automatically.
3. Tap, click, or press SPACE to flip gravity and switch between floor and ceiling.
4. Avoid fixed and moving spikes; touching one ends the run.
5. Collect crystals and reach the yellow goal gate to clear the stage.
6. After a crash, retry the stage or go back to the title.

## Technology

- [Phaser](https://phaser.io/) 3.90.0, bundled locally (no CDN)
- YouTube Playables SDK integration: `firstFrameReady` / `gameReady`,
  cloud save via `loadData` / `saveData`, `sendScore`, audio state
  following YouTube settings, pause/resume handling, `getLanguage`,
  and an interstitial ad at natural breaks (every third game-over
  transition)
- No external network calls other than the YouTube Playables SDK,
  no sharing prompts, no external links

## 日本語

ワンタップで重力を反転させるアクションゲームです。タップ／クリック／
SPACEで床と天井を切り替え、固定トゲと動くトゲを避けながら
クリスタルを集めてゴールゲートを目指します。ステージごとにトゲの
配置パターンが変わり、進むほど速くなります。ベストスコアは保存されます。

プレイはこちら: https://sin1234567.github.io/grav-flip-dash/

## License

Phaser is licensed under the MIT License. See
[LICENSE-phaser.txt](LICENSE-phaser.txt).
