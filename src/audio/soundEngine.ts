export interface RadioStation {
  id: string;
  name: string;
  bpm: number;
  chords: number[][];
  bassRoot: number[];
}

export const PORT_FM_STATIONS: RadioStation[] = [
  {
    id: 'tide-table',
    name: 'Tide Table 03',
    bpm: 78,
    chords: [
      [220.0, 261.63, 329.63, 392.0], // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [146.83, 174.61, 220.0, 261.63], // Dm7
      [164.81, 196.0, 246.94, 329.63], // Em7
    ],
    bassRoot: [55.0, 43.65, 36.71, 41.2],
  },
  {
    id: 'ballast',
    name: 'Ballast Current',
    bpm: 92,
    chords: [
      [196.0, 233.08, 293.66, 349.23], // Gm7
      [155.56, 196.0, 233.08, 293.66], // Ebmaj7
      [130.81, 155.56, 196.0, 233.08], // Cm7
      [146.83, 185.0, 220.0, 261.63],  // D7
    ],
    bassRoot: [49.0, 38.89, 32.7, 36.71],
  },
  {
    id: 'night-sluice',
    name: 'Night Sluice',
    bpm: 66,
    chords: [
      [164.81, 196.0, 246.94, 293.66], // Em7
      [130.81, 164.81, 196.0, 246.94], // Cmaj7
      [110.0, 130.81, 164.81, 196.0],  // Am7
      [123.47, 146.83, 185.0, 220.0],  // Bm7
    ],
    bassRoot: [41.2, 32.7, 27.5, 30.87],
  },
];

export interface SoundEngine {
  enabled: boolean;
  stationIndex: number;
  unlock: () => void;
  setEnabled: (on: boolean) => void;
  cycleStation: () => RadioStation;
  getStation: () => RadioStation;
  update: (params: {
    dt: number;
    driving: boolean;
    speedKmh: number;
    rpmNorm: number;
    throttle: number;
    nitro: number;
    rainIntensity: number;
    inCockpit: boolean;
  }) => void;
  playRadioChime: () => void;
  playHandover: () => void;
  playHorn: () => void;
  playImpact: (strength: number) => void;
  dispose: () => void;
}

export function createSoundEngine(): SoundEngine {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let engineOsc1: OscillatorNode | null = null;
  let engineOsc2: OscillatorNode | null = null;
  let engineFilter: BiquadFilterNode | null = null;
  let engineGain: GainNode | null = null;
  let rainGain: GainNode | null = null;
  let tireGain: GainNode | null = null;
  let tireFilter: BiquadFilterNode | null = null;
  let radioBus: GainNode | null = null;

  let enabled = true;
  let stationIndex = 0;
  let beatTimer = 0;
  let stepCount = 0;

  function initGraph(): void {
    if (ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = enabled ? 0.55 : 0;
    masterGain.connect(ctx.destination);

    // 1. Engine Dual-Oscillator Boxer Synth
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 180;
    engineFilter.Q.value = 2.6;

    engineGain = ctx.createGain();
    engineGain.gain.value = 0.0;

    engineOsc1 = ctx.createOscillator();
    engineOsc1.type = 'sawtooth';
    engineOsc1.frequency.value = 54;

    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'triangle';
    engineOsc2.frequency.value = 108;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.55;
    engineOsc1.connect(engineFilter);
    engineOsc2.connect(subGain);
    subGain.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(masterGain);

    engineOsc1.start();
    engineOsc2.start();

    // 2. Shared Noise Buffer for Ambient Rain & Wet Tire Spray
    const bufLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.06 * white) / 1.06;
      data[i] = last * 2.8 + white * 0.22;
    }

    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuf;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 920;
    rainFilter.Q.value = 0.6;
    rainGain = ctx.createGain();
    rainGain.gain.value = 0.09;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(masterGain);
    rainSrc.start();

    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = noiseBuf;
    tireSrc.loop = true;
    tireFilter = ctx.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.value = 1350;
    tireFilter.Q.value = 0.9;
    tireGain = ctx.createGain();
    tireGain.gain.value = 0;
    tireSrc.connect(tireFilter);
    tireFilter.connect(tireGain);
    tireGain.connect(masterGain);
    tireSrc.start();

    // 3. PORT FM Radio Synth Bus
    radioBus = ctx.createGain();
    radioBus.gain.value = 0.14;
    const radioLp = ctx.createBiquadFilter();
    radioLp.type = 'lowpass';
    radioLp.frequency.value = 1450;
    radioBus.connect(radioLp);
    radioLp.connect(masterGain);
  }

  function unlock(): void {
    initGraph();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  function setEnabled(on: boolean): void {
    enabled = on;
    if (on) unlock();
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(on ? 0.55 : 0.0, ctx.currentTime, 0.05);
    }
  }

  function cycleStation(): RadioStation {
    stationIndex = (stationIndex + 1) % PORT_FM_STATIONS.length;
    playRadioChime();
    return PORT_FM_STATIONS[stationIndex];
  }

  function triggerRadioStep(): void {
    if (!ctx || !radioBus || !enabled || ctx.state !== 'running') return;
    const station = PORT_FM_STATIONS[stationIndex];
    const now = ctx.currentTime;
    const barIdx = Math.floor(stepCount / 4) % station.chords.length;
    const beatInBar = stepCount % 4;

    if (beatInBar === 0) {
      // Soft ambient Rhodes-like cyberpunk chord pad
      const chord = station.chords[barIdx];
      chord.forEach((freq) => {
        const osc = ctx!.createOscillator();
        const g = ctx!.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.11, now + 0.14);
        g.gain.exponentialRampToValueAtTime(0.001, now + 2.4);
        osc.connect(g);
        g.connect(radioBus!);
        osc.start(now);
        osc.stop(now + 2.5);
      });

      // Warm sub bass pulse
      const bass = ctx.createOscillator();
      const bg = ctx.createGain();
      bass.type = 'sine';
      bass.frequency.value = station.bassRoot[barIdx];
      bg.gain.setValueAtTime(0.001, now);
      bg.gain.linearRampToValueAtTime(0.32, now + 0.05);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 1.8);
      bass.connect(bg);
      bg.connect(radioBus);
      bass.start(now);
      bass.stop(now + 1.9);
    } else if (beatInBar === 2) {
      // Delicate arpeggio chime accent
      const chord = station.chords[barIdx];
      const note = chord[(stepCount + 1) % chord.length] * 2;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = note;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.06, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.connect(g);
      g.connect(radioBus);
      osc.start(now);
      osc.stop(now + 0.7);
    }

    stepCount++;
  }

  function update(params: {
    dt: number;
    driving: boolean;
    speedKmh: number;
    rpmNorm: number;
    throttle: number;
    nitro: number;
    rainIntensity: number;
    inCockpit: boolean;
  }): void {
    if (!ctx || !enabled || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    // Engine frequency & timbre
    if (engineOsc1 && engineOsc2 && engineFilter && engineGain) {
      if (params.driving) {
        const baseFreq = 46 + params.rpmNorm * 125 + params.nitro * 28;
        engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
        engineOsc2.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.04);
        const cutoff = (params.inCockpit ? 210 : 320) + params.rpmNorm * 580 + params.throttle * 260 + params.nitro * 420;
        engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
        const vol = (params.inCockpit ? 0.14 : 0.19) + params.throttle * 0.08 + params.nitro * 0.06;
        engineGain.gain.setTargetAtTime(vol, now, 0.06);
      } else {
        engineGain.gain.setTargetAtTime(0.0, now, 0.12);
      }
    }

    // Rain ambience
    if (rainGain) {
      const targetRain = (params.inCockpit ? 0.055 : 0.11) * Math.max(0.25, params.rainIntensity);
      rainGain.gain.setTargetAtTime(targetRain, now, 0.12);
    }

    // Wet tire water hiss
    if (tireGain && tireFilter) {
      const speedFactor = Math.min(1, params.speedKmh / 110);
      const hiss = params.driving ? speedFactor * 0.14 * (params.inCockpit ? 0.65 : 1.0) : 0;
      tireGain.gain.setTargetAtTime(hiss, now, 0.08);
      tireFilter.frequency.setTargetAtTime(850 + speedFactor * 1450, now, 0.08);
    }

    // PORT FM Radio Sequencer
    const station = PORT_FM_STATIONS[stationIndex];
    const beatDur = 60 / station.bpm;
    beatTimer += params.dt;
    if (beatTimer >= beatDur) {
      beatTimer -= beatDur;
      triggerRadioStep();
    }
  }

  function playRadioChime(): void {
    if (!ctx || !masterGain || !enabled) return;
    const now = ctx.currentTime;
    [660, 880].forEach((freq, idx) => {
      const osc = ctx!.createOscillator();
      const g = ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.001, now + idx * 0.07);
      g.gain.linearRampToValueAtTime(0.09, now + idx * 0.07 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.16);
      osc.connect(g);
      g.connect(masterGain!);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.18);
    });
  }

  function playHandover(): void {
    if (!ctx || !masterGain || !enabled) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx!.createOscillator();
      const g = ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.001, now + idx * 0.08);
      g.gain.linearRampToValueAtTime(0.12, now + idx * 0.08 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.35);
      osc.connect(g);
      g.connect(masterGain!);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.38);
    });
  }

  function playHorn(): void {
    if (!ctx || !masterGain || !enabled) return;
    const now = ctx.currentTime;
    [349.23, 440.0].forEach((freq) => {
      const osc = ctx!.createOscillator();
      const g = ctx!.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const filt = ctx!.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 1100;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.connect(filt);
      filt.connect(g);
      g.connect(masterGain!);
      osc.start(now);
      osc.stop(now + 0.35);
    });
  }

  function playImpact(strength: number): void {
    if (!ctx || !masterGain || !enabled) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    g.gain.setValueAtTime(Math.min(0.26, strength * 0.18), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  return {
    get enabled() {
      return enabled;
    },
    get stationIndex() {
      return stationIndex;
    },
    unlock,
    setEnabled,
    cycleStation,
    getStation: () => PORT_FM_STATIONS[stationIndex],
    update,
    playRadioChime,
    playHandover,
    playHorn,
    playImpact,
    dispose: () => {
      void ctx?.close();
      ctx = null;
    },
  };
}
