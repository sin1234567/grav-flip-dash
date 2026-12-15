// =========================================================
// 1. 外部音声ファイル不要の Web Audio シンセサイザー
//    YouTube Playables の音声設定（isAudioEnabled / onAudioEnabledChange）を最優先
// =========================================================
class SoundFX {
  constructor() {
    this.ctx = null;
    this.ytAudioEnabled = true;
    this.pausedBySystem = false;
  }

  isEffectiveMuted() {
    return !this.ytAudioEnabled || this.pausedBySystem;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended' && !this.isEffectiveMuted()) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  syncContextState() {
    if (!this.ctx) return;
    if (this.isEffectiveMuted()) {
      if (this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setYtAudioEnabled(enabled) {
    this.ytAudioEnabled = Boolean(enabled);
    this.syncContextState();
  }


  setSystemPaused(paused) {
    this.pausedBySystem = Boolean(paused);
    this.syncContextState();
  }

  playTone({ freqStart, freqEnd, duration, type = 'sine', gainPeak = 0.14, delay = 0 }) {
    if (this.isEffectiveMuted()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  flip(gravSign) {
    if (gravSign < 0) {
      this.playTone({ freqStart: 280, freqEnd: 560, duration: 0.11, type: 'triangle', gainPeak: 0.14 });
    } else {
      this.playTone({ freqStart: 520, freqEnd: 240, duration: 0.11, type: 'triangle', gainPeak: 0.14 });
    }
  }

  gem() {
    this.playTone({ freqStart: 660, freqEnd: 880, duration: 0.09, type: 'sine', gainPeak: 0.14, delay: 0 });
    this.playTone({ freqStart: 990, freqEnd: 1320, duration: 0.14, type: 'sine', gainPeak: 0.14, delay: 0.06 });
  }

  clear() {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      this.playTone({ freqStart: freq, freqEnd: freq * 1.02, duration: 0.16, type: 'triangle', gainPeak: 0.13, delay: idx * 0.07 });
    });
  }

  crash() {
    this.playTone({ freqStart: 210, freqEnd: 55, duration: 0.28, type: 'sawtooth', gainPeak: 0.16 });
  }
}

// =========================================================
// 2. ハイスコア管理
//    - Playables環境: ytgame.game.loadData / saveData / engagement.sendScore
//    - 通常Web: メモリ内のみ（セッション内保持）
// =========================================================
class SaveManager {
  constructor() {
    this.highScore = 0;
    this.loadCompleted = false;
    this.dirty = false;
    this.isPlayables = typeof window.ytgame !== 'undefined' && Boolean(window.ytgame.IN_PLAYABLES_ENV);
  }

  async init() {
    if (this.loadCompleted) return this.highScore;
    if (this.isPlayables && window.ytgame.game && typeof window.ytgame.game.loadData === 'function') {
      try {
        const raw = await window.ytgame.game.loadData();
        if (typeof raw === 'string' && raw.length > 0) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.highScore === 'number' && Number.isFinite(parsed.highScore)) {
            this.highScore = Math.max(0, Math.floor(parsed.highScore));
          }
        }
      } catch (_) {}
    }
    this.loadCompleted = true;
    return this.highScore;
  }

  async persistIfNeeded() {
    if (!this.dirty) return false;
    if (!this.isPlayables) { this.dirty = false; return true; }
    if (!this.loadCompleted) return false;
    const payload = JSON.stringify({ version: 1, highScore: this.highScore });
    let saved = true;
    if (window.ytgame.game && typeof window.ytgame.game.saveData === 'function') {
      try { await window.ytgame.game.saveData(payload); } catch (_) { saved = false; }
    }
    if (window.ytgame.engagement && typeof window.ytgame.engagement.sendScore === 'function') {
      try { await window.ytgame.engagement.sendScore({ value: Math.floor(this.highScore) }); } catch (_) {}
    }
    this.dirty = false;
    return saved;
  }

  async recordScore(score) {
    const cleanScore = Math.max(0, Math.floor(Number(score) || 0));
    const updated = cleanScore > this.highScore;
    if (updated) this.highScore = cleanScore;
    // ゲームオーバー時はベスト更新の有無にかかわらず保存とスコア送信を行う
    // （スコア0でもTest SuiteのCloud save / sendScore項目を満たすため）。
    // loadData完了後に呼ぶ順序は維持する。
    if (this.isPlayables && !this.loadCompleted) await this.init();
    this.dirty = true;
    await this.persistIfNeeded();
    return { updated, highScore: this.highScore };
  }
}

const sfx = new SoundFX();
const saveManager = new SaveManager();
let gameReadySent = false;

function notifyFirstFrameReady() {
  if (typeof window.ytgame !== 'undefined' && window.ytgame.game && typeof window.ytgame.game.firstFrameReady === 'function') {
    window.ytgame.game.firstFrameReady();
  }
}

function notifyGameReadyOnce() {
  if (gameReadySent) return;
  gameReadySent = true;
  if (typeof window.ytgame !== 'undefined' && window.ytgame.game && typeof window.ytgame.game.gameReady === 'function') {
    window.ytgame.game.gameReady();
  }
}

// =========================================================
// 言語（ytgame.system.getLanguage: jaで日本語、それ以外英語）
// =========================================================
let LANG = 'en';
const STRINGS = {
  en: {
    howto: 'Tap / Click / SPACE to flip gravity\nDodge the spikes and collect crystals',
    retry: '\u21bb Retry',
    title: '\u2302 Title',
    clearNext: 'Tap for the next stage',
    gameOverKeys: '[Space/Enter: Retry  Esc: Title]',
    showingAd: 'Showing ad\u2026'
  },
  ja: {
    howto: 'タップ / クリック / SPACE で重力反転\n固定トゲと動くトゲを避けてクリスタルを集めよう',
    retry: '\u21bb 再挑戦',
    title: '\u2302 タイトル',
    clearNext: 'タップで次のステージへ',
    gameOverKeys: '[Space/Enter: 再挑戦  Esc: タイトル]',
    showingAd: '広告を表示しています\u2026'
  }
};
function t(key) { return (STRINGS[LANG] || STRINGS.en)[key]; }
function detectLanguage() {
  try {
    if (typeof window.ytgame !== 'undefined' && window.ytgame.system && typeof window.ytgame.system.getLanguage === 'function') {
      const lang = window.ytgame.system.getLanguage();
      LANG = (typeof lang === 'string' && lang.toLowerCase().startsWith('ja')) ? 'ja' : 'en';
      return LANG;
    }
  } catch (_) {}
  LANG = 'en';
  return LANG;
}

// =========================================================
// インタースティシャル広告
// ゲームオーバー後の再挑戦／タイトル遷移のうち3回に1回だけリクエスト
// =========================================================
// =========================================================
// システム一時停止（onPause/onResume）の状態管理
// 広告表示中はSDKがonPauseを送ってくるが、広告Promiseが解決しない
// 環境（公式Test Suite等）ではonResumeが来ないままになる。そのため
// 「広告中に受けたpause」と「それ以外のpause」を区別し、広告終了／
// タイムアウト時には広告起因のpauseだけをゲーム側で解除する。
// 広告開始前から一時停止していた場合や、広告中に追加のonPauseを
// 受けた場合は勝手に再開しない。
// =========================================================
const PauseState = {
  systemPaused: false,      // onPauseを受けて停止中か
  pausedBeforeAd: false,    // 広告開始時点で既に停止していたか
  adCausedPause: false,     // 広告中に受けた（広告起因とみなす）pauseか
  extraPauseDuringAd: false // 広告中に追加で受けたonPauseがあるか
};

function pauseScenes() {
  try { if (!phaserGame) return; } catch (_) { return; }
  if (phaserGame.scene.isActive('FlipTitleScene')) phaserGame.scene.pause('FlipTitleScene');
  if (phaserGame.scene.isActive('FlipGameScene')) phaserGame.scene.pause('FlipGameScene');
}

function resumeScenes() {
  try { if (!phaserGame) return; } catch (_) { return; }
  ['FlipTitleScene', 'FlipGameScene'].forEach((key) => {
    if (phaserGame.scene.isPaused(key)) phaserGame.scene.resume(key);
    const sc = phaserGame.scene.getScene(key);
    if (sc) {
      if (sc.input) sc.input.enabled = true;
      if (sc.physics && sc.physics.world && sc.physics.world.paused) sc.physics.world.resume();
    }
  });
}

function handleSystemPause() {
  if (AdsManager.adShowing) {
    if (!PauseState.systemPaused && !PauseState.pausedBeforeAd && !PauseState.adCausedPause) {
      PauseState.adCausedPause = true;
    } else {
      // 広告開始前からの停止、または広告中の追加onPauseは
      // ユーザー／システム意図の停止とみなし、自動再開しない。
      PauseState.extraPauseDuringAd = true;
    }
  }
  PauseState.systemPaused = true;
  sfx.setSystemPaused(true);
  pauseScenes();
  saveManager.persistIfNeeded().catch(() => {});
}

function handleSystemResume() {
  PauseState.systemPaused = false;
  PauseState.pausedBeforeAd = false;
  PauseState.adCausedPause = false;
  PauseState.extraPauseDuringAd = false;
  sfx.setSystemPaused(false);
  resumeScenes();
}

// 広告終了／タイムアウト時に、広告起因のpauseだけを解除する。
// 後からonResumeが来ても、既に再開済みなら何も起きない。
function clearAdCausedPause() {
  if (!PauseState.adCausedPause || PauseState.pausedBeforeAd || PauseState.extraPauseDuringAd) return;
  PauseState.adCausedPause = false;
  PauseState.systemPaused = false;
  sfx.setSystemPaused(false);
  resumeScenes();
}

const AdsManager = {
  gameOverTransitions: 0,
  adShowing: false,
  adTimeoutMs: 20000,
  adToken: 0,
  async maybeShowBeforeTransition(onShow) {
    this.gameOverTransitions += 1;
    if (this.gameOverTransitions % 3 !== 0) return false;
    if (this.adShowing) return false;
    if (typeof window.ytgame === 'undefined' || !window.ytgame.ads || typeof window.ytgame.ads.requestInterstitialAd !== 'function') return false;
    this.adShowing = true;
    PauseState.pausedBeforeAd = PauseState.systemPaused;
    PauseState.adCausedPause = false;
    PauseState.extraPauseDuringAd = false;
    const token = ++this.adToken;
    if (typeof onShow === 'function') onShow();
    try {
      // ウォッチドッグ: 広告Promiseが解決しない環境（Test Suite等）でも
      // 20秒で遷移を続行する。後から解決してもraceは確定済みで二重遷移しない。
      await Promise.race([
        Promise.resolve().then(() => window.ytgame.ads.requestInterstitialAd()),
        new Promise((resolve) => setTimeout(resolve, this.adTimeoutMs))
      ]);
    } catch (_) {
    } finally {
      if (this.adToken === token) {
        this.adShowing = false;
        // onResumeが来ない環境でも入力不能にならないよう、
        // 広告起因のpauseはここで解除してから遷移する。
        clearAdCausedPause();
      }
    }
    return true;
  }
};

// =========================================================
// 3. ステージごとのトゲ＆クリスタル配置パターン定義
// =========================================================
const STAGE_PATTERNS = [
  {
    name: 'PATTERN A',
    staticSpikes: [
      { x: 165, surface: 'floor' },
      { x: 345, surface: 'floor' }
    ],
    movingSpikes: [
      { axis: 'y', x: 255, y: 260, minY: 100, maxY: 540, speed: 120, dir: 1 }
    ],
    gems: [
      [165, 140],
      [255, 170],
      [345, 140],
      [410, 480]
    ]
  },
  {
    name: 'PATTERN B',
    staticSpikes: [
      { x: 150, surface: 'ceiling' },
      { x: 350, surface: 'floor' }
    ],
    movingSpikes: [
      { axis: 'x', x: 245, y: 568, minX: 185, maxX: 315, speed: 95, dir: 1, surface: 'floor' },
      { axis: 'y', x: 395, y: 320, minY: 110, maxY: 530, speed: 150, dir: -1 }
    ],
    gems: [
      [150, 490],
      [245, 160],
      [350, 150],
      [415, 320]
    ]
  },
  {
    name: 'PATTERN C',
    staticSpikes: [
      { x: 145, surface: 'floor' },
      { x: 395, surface: 'ceiling' }
    ],
    movingSpikes: [
      { axis: 'x', x: 210, y: 72, minX: 165, maxX: 280, speed: 110, dir: 1, surface: 'ceiling' },
      { axis: 'y', x: 315, y: 340, minY: 115, maxY: 525, speed: 175, dir: 1 },
      { axis: 'x', x: 375, y: 568, minX: 325, maxX: 415, speed: 115, dir: -1, surface: 'floor' }
    ],
    gems: [
      [175, 165],
      [260, 480],
      [315, 150],
      [405, 175]
    ]
  },
  {
    name: 'PATTERN D',
    staticSpikes: [
      { x: 140, surface: 'ceiling' }
    ],
    movingSpikes: [
      { axis: 'y', x: 195, y: 150, minY: 105, maxY: 535, speed: 185, dir: 1 },
      { axis: 'x', x: 275, y: 568, minX: 225, maxX: 335, speed: 135, dir: 1, surface: 'floor' },
      { axis: 'y', x: 355, y: 490, minY: 105, maxY: 535, speed: 195, dir: -1 },
      { axis: 'x', x: 400, y: 72, minX: 365, maxX: 425, speed: 120, dir: -1, surface: 'ceiling' }
    ],
    gems: [
      [195, 320],
      [275, 160],
      [355, 320],
      [410, 490]
    ]
  }
];

function getStagePattern(stage) {
  const idx = (Math.max(1, stage) - 1) % STAGE_PATTERNS.length;
  return STAGE_PATTERNS[idx];
}

// =========================================================
// 4. ゲームシーン
// =========================================================
class FlipBootScene extends Phaser.Scene {
  constructor() {
    super('FlipBootScene');
  }

  async create() {
    notifyFirstFrameReady();
    detectLanguage();

    if (typeof window.ytgame !== 'undefined' && window.ytgame.system) {
      if (typeof window.ytgame.system.isAudioEnabled === 'function') {
        try {
          sfx.setYtAudioEnabled(window.ytgame.system.isAudioEnabled());
        } catch (_) {}
      }
      if (typeof window.ytgame.system.onAudioEnabledChange === 'function') {
        window.ytgame.system.onAudioEnabledChange((isAudioEnabled) => {
          sfx.setYtAudioEnabled(isAudioEnabled);
        });
      }
      if (typeof window.ytgame.system.onPause === 'function') {
        window.ytgame.system.onPause(handleSystemPause);
      }
      if (typeof window.ytgame.system.onResume === 'function') {
        window.ytgame.system.onResume(handleSystemResume);
      }
    }

    await saveManager.init();
    this.scene.start('FlipTitleScene');
  }
}

class FlipTitleScene extends Phaser.Scene {
  constructor() {
    super('FlipTitleScene');
  }

  create() {
    const { width, height } = this.scale;

    this.add.rectangle(width / 2, height / 2, width, height, 0x0d1321);
    this.add.text(width / 2, height * 0.27, 'GRAV-FLIP\nDASH', {
      fontSize: '42px',
      fontStyle: 'bold',
      color: '#38bdf8',
      align: 'center'
    }).setOrigin(0.5);

    this.bestText = this.add.text(width / 2, height * 0.43, `BEST: ${saveManager.highScore}`, {
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#34d399'
    }).setOrigin(0.5);

    this.add.text(width / 2, height * 0.58, t('howto'), {
      fontSize: '16px',
      color: '#cbd5e1',
      align: 'center',
      lineSpacing: 8
    }).setOrigin(0.5);

    const startBtn = this.add.text(width / 2, height * 0.76, '▶ START', {
      fontSize: '26px',
      fontStyle: 'bold',
      color: '#facc15',
      backgroundColor: '#1e293b',
      padding: { x: 24, y: 12 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });

    const goPlay = () => {
      sfx.ensureContext();
      this.scene.start('FlipGameScene', { stage: 1, score: 0 });
    };
    startBtn.on('pointerdown', goPlay);
    this.input.keyboard.once('keydown-SPACE', goPlay);

    notifyGameReadyOnce();
  }

  refreshBestText() {
    if (this.bestText && this.bestText.active) {
      this.bestText.setText(`BEST: ${saveManager.highScore}`);
    }
  }
}

class FlipGameScene extends Phaser.Scene {
  constructor() {
    super('FlipGameScene');
  }

  init(data) {
    this.stage = data.stage || 1;
    this.score = data.score || 0;
    this.gravSign = 1;
    this.isEnded = false;
    this.isGameOver = false;
    this.afterimageTimer = 0;
    this.trailPoints = [];
    this.trailTimer = 0;
    this.movingSpikeItems = [];
  }

  create() {
    const W = 480;
    const H = 640;
    this.createSprites();

    const pattern = getStagePattern(this.stage);

    const bg = this.add.graphics();
    bg.lineStyle(1, 0x172033, 0.7);
    for (let x = 0; x <= W; x += 40) bg.lineBetween(x, 0, x, H);
    for (let y = 0; y <= H; y += 40) bg.lineBetween(0, y, W, y);

    const ceilingY = 48;
    const floorY = H - 48;

    this.rails = this.physics.add.staticGroup();
    for (let x = 16; x < W; x += 32) {
      this.rails.create(x, ceilingY, 'rail');
      this.rails.create(x, floorY, 'rail');
    }

    // 飛行軌跡リボン（単一Graphicsに描画。点数は上限固定で増え続けない）
    this.trailGraphics = this.add.graphics().setDepth(5);
    this.trailPoints = [];
    this.trailTimer = 0;

    this.player = this.physics.add.sprite(70, floorY - 26, 'runner');
    this.player.setCollideWorldBounds(true);
    this.player.setDepth(10);

    this.goal = this.physics.add.staticSprite(W - 44, H / 2, 'goal');

    this.spikes = this.physics.add.staticGroup();
    (pattern.staticSpikes || []).forEach(({ x, surface }) => {
      if (surface === 'ceiling') {
        const s = this.spikes.create(x, ceilingY + 22, 'spike');
        s.setFlipY(true);
        s.refreshBody();
      } else {
        const s = this.spikes.create(x, floorY - 22, 'spike');
        s.setFlipY(false);
        s.refreshBody();
      }
    });

    this.movingSpikes = this.physics.add.group({ allowGravity: false });
    this.movingSpikeItems = [];

    (pattern.movingSpikes || []).forEach((spec) => {
      const sprite = this.movingSpikes.create(spec.x, spec.y, 'movingSpike');
      sprite.setImmovable(true);
      sprite.body.setAllowGravity(false);

      const dir = spec.dir === -1 ? -1 : 1;
      if (spec.axis === 'x') {
        const minX = spec.minX ?? spec.x - 40;
        const maxX = spec.maxX ?? spec.x + 40;
        const speed = spec.speed ?? 100;
        if (spec.surface === 'ceiling') {
          sprite.setFlipY(true);
        }
        sprite.setVelocityX(dir * speed);
        this.movingSpikeItems.push({ sprite, axis: 'x', min: minX, max: maxX, speed, dir });
      } else {
        const minY = spec.minY ?? 100;
        const maxY = spec.maxY ?? H - 100;
        const speed = spec.speed ?? 120;
        sprite.setFlipY(dir < 0);
        sprite.setVelocityY(dir * speed);
        this.movingSpikeItems.push({ sprite, axis: 'y', min: minY, max: maxY, speed, dir });
      }
    });

    this.gems = this.physics.add.group({ allowGravity: false });
    (pattern.gems || []).forEach(([gx, gy]) => {
      const g = this.gems.create(gx, gy, 'gem');
      g.setImmovable(true);
    });

    this.physics.world.gravity.y = 980 * this.gravSign;
    this.physics.add.collider(this.player, this.rails);
    this.physics.add.overlap(this.player, this.gems, this.takeGem, null, this);
    this.physics.add.overlap(this.player, this.spikes, () => this.endRun(false), null, this);
    this.physics.add.overlap(this.player, this.movingSpikes, () => this.endRun(false), null, this);
    this.physics.add.overlap(this.player, this.goal, () => this.endRun(true), null, this);

    this.gameOverGroup = this.add.container(W / 2, H / 2).setDepth(50).setVisible(false);

    const panelBg = this.add.rectangle(0, 0, 320, 210, 0x0f172a, 0.94)
      .setStrokeStyle(2, 0xf43f5e);
    this.gameOverTitle = this.add.text(0, -64, 'CRASH!', {
      fontSize: '28px',
      fontStyle: 'bold',
      color: '#f43f5e',
      align: 'center'
    }).setOrigin(0.5);

    this.gameOverSub = this.add.text(0, -18, '', {
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#fde047',
      align: 'center'
    }).setOrigin(0.5);

    const retryBtn = this.add.text(-72, 48, t('retry'), {
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#0f172a',
      backgroundColor: '#38bdf8',
      padding: { x: 14, y: 8 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });

    const titleBtn = this.add.text(76, 48, t('title'), {
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#f8fafc',
      backgroundColor: '#334155',
      padding: { x: 14, y: 8 }
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });

    this.adOverlay = this.add.text(W / 2, H / 2, t('showingAd'), {
      fontSize: '20px', fontStyle: 'bold', color: '#f8fafc',
      backgroundColor: '#0f172ae6', padding: { x: 20, y: 14 }
    }).setOrigin(0.5).setDepth(60).setVisible(false);
    this.transitioning = false;
    const doRetry = async () => {
      if (this.transitioning) return;
      this.transitioning = true;
      await AdsManager.maybeShowBeforeTransition(() => this.adOverlay.setVisible(true));
      this.scene.restart({ stage: this.stage, score: this.score });
    };
    const doTitle = async () => {
      if (this.transitioning) return;
      this.transitioning = true;
      await AdsManager.maybeShowBeforeTransition(() => this.adOverlay.setVisible(true));
      this.scene.start('FlipTitleScene');
    };

    retryBtn.on('pointerdown', (pointer, localX, localY, event) => {
      event.stopPropagation();
      doRetry();
    });
    titleBtn.on('pointerdown', (pointer, localX, localY, event) => {
      event.stopPropagation();
      doTitle();
    });

    this.gameOverGroup.add([panelBg, this.gameOverTitle, this.gameOverSub, retryBtn, titleBtn]);

    this.clearBanner = this.add.text(W / 2, H / 2, '', {
      fontSize: '26px',
      fontStyle: 'bold',
      color: '#fde047',
      backgroundColor: '#0f172ae6',
      align: 'center',
      padding: { x: 20, y: 14 }
    }).setOrigin(0.5).setDepth(45).setVisible(false);

    const flipAction = () => {
      if (this.transitioning) return;
      if (this.isGameOver) {
        doRetry();
        return;
      }
      if (this.isEnded) return;

      sfx.ensureContext();
      this.gravSign *= -1;
      this.physics.world.gravity.y = 980 * this.gravSign;
      this.player.setFlipY(this.gravSign < 0);
      this.player.setVelocityY(this.gravSign * 140);
      sfx.flip(this.gravSign);
    };

    this.input.on('pointerdown', flipAction);
    this.input.keyboard.on('keydown-SPACE', flipAction);
    this.input.keyboard.on('keydown-UP', flipAction);
    this.input.keyboard.on('keydown-W', flipAction);
    this.input.keyboard.on('keydown-ENTER', () => {
      if (this.isGameOver) doRetry();
    });
    this.input.keyboard.on('keydown-ESC', () => {
      if (this.isGameOver) doTitle();
    });

    this.hud = this.add.text(14, 12, '', {
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#f8fafc'
    });
    this.refreshHud();
  }

  createSprites() {
    if (this.textures.exists('runner')) return;
    const g = this.make.graphics({ x: 0, y: 0, add: false });

    g.fillStyle(0x38bdf8, 1);
    g.fillRoundedRect(2, 2, 24, 24, 5);
    g.fillStyle(0x0f172a, 1);
    g.fillRect(16, 8, 6, 4);
    g.generateTexture('runner', 28, 28);

    g.clear();
    g.fillStyle(0x334155, 1);
    g.fillRect(0, 0, 32, 32);
    g.fillStyle(0x64748b, 1);
    g.fillRect(0, 0, 32, 6);
    g.generateTexture('rail', 32, 32);

    g.clear();
    g.fillStyle(0xf43f5e, 1);
    g.fillTriangle(12, 2, 2, 22, 22, 22);
    g.generateTexture('spike', 24, 24);

    g.clear();
    g.fillStyle(0xfb923c, 1);
    g.fillTriangle(12, 2, 2, 22, 22, 22);
    g.lineStyle(1.5, 0xfef08a, 1);
    g.strokeTriangle(12, 3, 3, 21, 21, 21);
    g.generateTexture('movingSpike', 24, 24);

    g.clear();
    g.fillStyle(0x34d399, 1);
    g.fillCircle(10, 10, 8);
    g.generateTexture('gem', 20, 20);

    g.clear();
    g.fillStyle(0xfacc15, 0.9);
    g.fillRoundedRect(2, 2, 28, 60, 8);
    g.generateTexture('goal', 32, 64);

    g.destroy();
  }

  updateMovingSpikes() {
    this.movingSpikeItems.forEach((item) => {
      const { sprite, axis, min, max, speed } = item;
      if (!sprite || !sprite.active) return;

      if (this.isEnded) {
        sprite.setVelocity(0, 0);
        return;
      }

      if (axis === 'x') {
        if (sprite.x >= max && item.dir > 0) {
          item.dir = -1;
        } else if (sprite.x <= min && item.dir < 0) {
          item.dir = 1;
        }
        sprite.setVelocityX(item.dir * speed);
        sprite.setVelocityY(0);
      } else {
        if (sprite.y >= max && item.dir > 0) {
          item.dir = -1;
        } else if (sprite.y <= min && item.dir < 0) {
          item.dir = 1;
        }
        sprite.setVelocityY(item.dir * speed);
        sprite.setVelocityX(0);
        sprite.setFlipY(item.dir < 0);
      }
    });
  }

  // 空中（レールに触れていない）間だけ軌跡の点を記録し、フェードする
  // リボンとして描く。点は最大28個・寿命420msで、オブジェクトは増えない。
  updateTrail(time, delta) {
    const MAX_POINTS = 28;
    const LIFE_MS = 420;
    const body = this.player.body;
    const grounded = body && (body.blocked.down || body.blocked.up ||
      body.touching.down || body.touching.up);
    this.trailTimer += delta;
    if (!grounded && !this.isEnded && this.trailTimer >= 16) {
      this.trailTimer = 0;
      const last = this.trailPoints[this.trailPoints.length - 1];
      if (!last || Math.hypot(this.player.x - last.x, this.player.y - last.y) >= 4) {
        this.trailPoints.push({ x: this.player.x, y: this.player.y, born: time });
        if (this.trailPoints.length > MAX_POINTS) this.trailPoints.shift();
      }
    }
    while (this.trailPoints.length && time - this.trailPoints[0].born > LIFE_MS) {
      this.trailPoints.shift();
    }
    const g = this.trailGraphics;
    g.clear();
    const pts = this.trailPoints;
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const ageRatio = Math.max(0, 1 - (time - p1.born) / LIFE_MS);
      const headRatio = i / (pts.length - 1 || 1);
      const strength = ageRatio * (0.25 + 0.75 * headRatio);
      if (strength <= 0.01) continue;
      // 外側のグロー（シアン）と芯（白〜水色）の二重描き
      g.lineStyle(3 + 13 * strength, 0x38bdf8, 0.30 * strength);
      g.lineBetween(p0.x, p0.y, p1.x, p1.y);
      g.lineStyle(1.5 + 5.5 * strength, 0xe0f2fe, 0.85 * strength);
      g.lineBetween(p0.x, p0.y, p1.x, p1.y);
    }
  }

  update(time, delta) {
    this.updateMovingSpikes();
    this.updateTrail(time, delta);

    if (this.isEnded) {
      this.player.setVelocityX(0);
      return;
    }

    const moveSpeed = 165 + Math.min(this.stage - 1, 6) * 22;
    this.player.setVelocityX(moveSpeed);

    this.afterimageTimer += delta;
    if (this.afterimageTimer > 55) {
      this.afterimageTimer = 0;
      const ghost = this.add.image(this.player.x, this.player.y, 'runner')
        .setFlipY(this.gravSign < 0)
        .setAlpha(0.35)
        .setTint(0x38bdf8)
        .setDepth(6);
      this.tweens.add({
        targets: ghost,
        alpha: 0,
        duration: 180,
        onComplete: () => ghost.destroy()
      });
    }
  }

  takeGem(player, gem) {
    gem.destroy();
    this.score += 100;
    sfx.gem();
    this.refreshHud();
  }

  async endRun(cleared) {
    if (this.isEnded) return;
    this.isEnded = true;
    this.physics.world.gravity.y = 0;
    this.player.setVelocity(0, 0);
    this.movingSpikes.setVelocity(0, 0);

    if (cleared) {
      this.score += 300;
      sfx.clear();
      const res = await saveManager.recordScore(this.score);
      this.refreshHud();
      const bestNote = res.updated ? '\n★ NEW BEST!' : '';
      this.clearBanner.setText(`STAGE ${this.stage} CLEAR!${bestNote}\n${t('clearNext')}`).setVisible(true);
      this.time.delayedCall(250, () => {
        if (this.isGameOver) return;
        this.input.once('pointerdown', () => {
          if (this.isGameOver) return;
          this.scene.start('FlipGameScene', { stage: this.stage + 1, score: this.score });
        });
      });
    } else {
      this.isGameOver = true;
      sfx.crash();
      const res = await saveManager.recordScore(this.score);
      this.refreshHud();
      const bestNote = res.updated ? '★ NEW BEST!  ' : '';
      this.gameOverSub.setText(`${bestNote}SCORE: ${this.score}\n${t('gameOverKeys')}`);
      this.gameOverGroup.setVisible(true);
    }
  }

  refreshHud() {
    this.hud.setText(`STG ${this.stage}  SCORE ${this.score}  BEST ${saveManager.highScore}`);
  }
}

const phaserGame = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game-wrap',
  width: 480,
  height: 640,
  backgroundColor: '#0d1321',
  physics: {
    default: 'arcade',
    arcade: { gravity: { y: 980 }, debug: false }
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  scene: [FlipBootScene, FlipTitleScene, FlipGameScene]
});

window.__gravFlipDash = { saveManager, AdsManager, PauseState, sfx, game: phaserGame, getLang: () => LANG };
