'use client';

import type { CameraMode, GameSettings, QualityMode } from './matchData';

const CAMERAS: Array<{ id: CameraMode; label: string; desc: string }> = [
  { id: 'BROADCAST', label: '📺 BROADCAST', desc: 'TV side view, follows ball' },
  { id: 'CLOSE', label: '🔍 CLOSE', desc: 'Lower & tighter on play' },
  { id: 'BEHIND', label: '🎮 BEHIND PLAYER', desc: 'FC Mobile-style over-shoulder' },
];
const QUALITIES: Array<{ id: QualityMode; label: string; desc: string }> = [
  { id: 'HIGH', label: 'HIGH', desc: 'Sharpest, full shadows/crowd' },
  { id: 'BALANCED', label: 'BALANCED', desc: 'Recommended for iPad' },
  { id: 'PERFORMANCE', label: 'PERFORMANCE', desc: 'Smoothest on older devices' },
];

export function MatchSettings({ settings, muted, onChange, onToggleMute, onClose }: {
  settings: GameSettings;
  muted: boolean;
  onChange: (s: GameSettings) => void;
  onToggleMute: () => void;
  onClose: () => void;
}) {
  return (
    <div className="match-overlay settings-overlay" role="dialog" aria-label="Match settings">
      <h3>SETTINGS</h3>
      <div className="settings-panel">
        <b className="settings-title">CAMERA</b>
        <div className="settings-row">
          {CAMERAS.map((c) => (
            <button key={c.id} type="button" aria-pressed={settings.camera === c.id}
              className={`chip${settings.camera === c.id ? ' chip-on' : ''}`}
              onClick={() => onChange({ ...settings, camera: c.id })}>
              {c.label}<small>{c.desc}</small>
            </button>
          ))}
        </div>
        <b className="settings-title">GRAPHICS QUALITY</b>
        <div className="settings-row">
          {QUALITIES.map((q) => (
            <button key={q.id} type="button" aria-pressed={settings.quality === q.id}
              className={`chip${settings.quality === q.id ? ' chip-on' : ''}`}
              onClick={() => onChange({ ...settings, quality: q.id })}>
              {q.label}<small>{q.desc}</small>
            </button>
          ))}
        </div>
        <b className="settings-title">DISPLAY &amp; SOUND</b>
        <div className="settings-row">
          <button type="button" aria-pressed={settings.minimap}
            className={`chip${settings.minimap ? ' chip-on' : ''}`}
            onClick={() => onChange({ ...settings, minimap: !settings.minimap })}>
            🗺 MINIMAP<small>{settings.minimap ? 'On — bottom centre' : 'Off'}</small>
          </button>
          <button type="button" aria-pressed={!muted}
            className={`chip${!muted ? ' chip-on' : ''}`} onClick={onToggleMute}>
            {muted ? '🔇 SOUND OFF' : '🔊 SOUND ON'}<small>Tap to {muted ? 'unmute' : 'mute'}</small>
          </button>
          <label className="settings-volume">
            VOLUME {Math.round(settings.volume * 100)}%
            <input type="range" min={0} max={100} value={Math.round(settings.volume * 100)}
              aria-label="Sound volume"
              onChange={(e) => onChange({ ...settings, volume: Number(e.target.value) / 100 })} />
          </label>
        </div>
        <p className="settings-note">
          Controls: joystick feather = walk · mid tilt = jog · full tilt = run ·
          hold SPRINT for true sprint. Every action button also works defending:
          PASS tackle · THROUGH press · SKILL hunt · FINESSE chip/jockey · SHOOT block/clear.
        </p>
      </div>
      <div className="overlay-btns">
        <button type="button" className="primary-btn" onClick={onClose}>▶ BACK TO MATCH</button>
      </div>
    </div>
  );
}
