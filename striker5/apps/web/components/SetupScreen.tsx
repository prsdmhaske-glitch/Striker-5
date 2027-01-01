'use client';

import { useState } from 'react';
import {
  ARCHETYPES, CHARACTERS, CLUBS, DIFFICULTY_SETTINGS, FORMATIONS, GAME_MODES,
  type Archetype, type Character, type Club, type Difficulty, type Formation,
  BUILD_STAMP, type GameMode, type MatchConfig, type Weather,
} from './matchData';
import {
  ACHIEVEMENTS, UNLOCKS, dailyChallenge, levelFromXp, xpForLevel, type Progress,
} from './progression';
import type { SoundEngine } from './sound';
import { pickAwaySquad } from './gameCore';

// ============================ SETUP SCREEN ============================

function ClubCard({ club, selected, disabled, onPick, label }: {
  club: Club; selected: boolean; disabled?: boolean; onPick: () => void; label: string;
}) {
  return (
    <button
      type="button"
      className={`club-pick${selected ? ' picked' : ''}`}
      style={{ ['--club' as string]: club.accent }}
      disabled={disabled}
      onClick={onPick}
      aria-pressed={selected}
    >
      <span className="club-pick-crest" style={{ background: club.primary, color: club.secondary }}>{club.short}</span>
      <span className="club-pick-info">
        <b>{club.name}</b>
        <small>{club.league}</small>
        <small className="club-pick-style">{club.style}</small>
      </span>
      <span className="club-pick-ovr"><small>OVR</small><b>{club.rating}</b></span>
      {selected && <span className="club-pick-tag">{label}</span>}
    </button>
  );
}

export function SetupScreen({ mode, sound, progress, onStart, onExit, onFullscreen }: {
  mode: string;
  sound: SoundEngine;
  progress: Progress;
  onStart: (cfg: MatchConfig) => void;
  onExit: () => void;
  onFullscreen: () => void;
}) {
  const [homeClub, setHomeClub] = useState<Club>(() => {
    try {
      const id = (typeof window === 'undefined' ? null : window.localStorage.getItem('striker5-club'));
      return CLUBS.find((c) => c.id === id) ?? CLUBS[0]!;
    } catch { return CLUBS[0]!; }
  });
  const [awayClub, setAwayClub] = useState<Club>(() => CLUBS.find((c) => c.id !== homeClub.id) ?? CLUBS[1]!);
  const [formation, setFormation] = useState<Formation>(FORMATIONS[0]!);
  const [difficulty, setDifficulty] = useState<Difficulty>(mode.includes('RANKED') ? 'WORLD CLASS' : 'PRO');
  const [squadIds, setSquadIds] = useState<string[]>(['go', 'daichi', 'mika', 'kaito', 'renji']);
  const [gameMode, setGameMode] = useState<GameMode>(() =>
    (GAME_MODES.some((m) => m.id === mode) ? (mode as GameMode) : 'QUICK'));
  const [weather, setWeather] = useState<Weather>('CLEAR');
  const [archetype, setArchetype] = useState<Archetype>('DEVOURER');
  const [notice, setNotice] = useState('');
  const level = levelFromXp(progress.xp);
  const daily = dailyChallenge();

  const toggleChar = (id: string) => {
    sound.unlock(); sound.click();
    const name = CHARACTERS.find((c) => c.id === id)?.name ?? 'Player';
    if (squadIds.includes(id)) {
      setSquadIds(squadIds.filter((x) => x !== id));
      setNotice(`${name} removed — pick ${5 - (squadIds.length - 1)} more.`);
    } else if (squadIds.length >= 5) {
      // Full five: swap out the last pick instead of a dead tap.
      const replaced = CHARACTERS.find((c) => c.id === squadIds[4])?.name ?? 'last pick';
      setSquadIds([...squadIds.slice(0, 4), id]);
      setNotice(`${name} in, ${replaced} out — five is full, tap a picked player to remove them.`);
    } else {
      setSquadIds([...squadIds, id]);
      setNotice(squadIds.length === 4 ? 'Starting five complete — KICK OFF when ready.' : `${name} added (${squadIds.length + 1}/5).`);
    }
  };

  const squad = squadIds
    .map((id) => CHARACTERS.find((c) => c.id === id))
    .filter((c): c is Character => Boolean(c));
  const ready = squad.length === 5;

  const start = () => {
    if (!ready) return;
    sound.unlock(); sound.click();
    onStart({
      homeClub, awayClub, formation, difficulty, mode, gameMode, weather, archetype,
      levelBoost: Math.min(6, level - 1) + (level >= 7 ? 2 : 0),
      homeSquad: squad,
      awaySquad: pickAwaySquad(new Set(squadIds)),
    });
  };

  return (
    <section className="game-shell setup-shell" aria-label="Match setup">
      <div className="game-head">
        <div>
          <small>{mode} · TEAM SELECTION · {BUILD_STAMP}</small>
          <h2>BUILD YOUR <span>EGOIST FIVE</span></h2>
        </div>
        <div className="game-head-btns">
          <button type="button" className="icon-action" onClick={onFullscreen} aria-label="Toggle fullscreen landscape">⛶</button>
          <button type="button" className="ghost-btn" onClick={onExit}>EXIT</button>
        </div>
      </div>

      <div className="progress-panel">
        <div className="progress-main">
          <b>LEVEL {level}</b>
          <span className="hud-track progress-track">
            <i className="hud-fill" style={{ width: `${Math.min(100, ((progress.xp - xpForLevel(level)) / Math.max(1, xpForLevel(level + 1) - xpForLevel(level))) * 100)}%` }} />
          </span>
          <small>{progress.xp} XP · {progress.wins}W / {progress.matches} matches · {progress.goals} goals</small>
        </div>
        <div className="progress-meta">
          <span>🎯 Daily: {daily.label} {progress.daily.done ? '✅ done' : '(+120 XP)'}</span>
          <span>🏆 Weekly wins: {progress.weekly.wins} · Tournament: {progress.tournament.champion ? 'CHAMPION 👑 · ' : ''}{['Quarter-final', 'Semi-final', 'FINAL'][progress.tournament.round]}</span>
          <span>📈 Career: {progress.career.points} pts · fixture {progress.career.fixture + 1}/5 · Achievements {progress.achievements.length}/{Object.keys(ACHIEVEMENTS).length}</span>
          {Object.keys(progress.career.table).length > 0 && (
            <span>📋 Table: {Object.entries(progress.career.table).sort((a, b) => b[1] - a[1]).map(([club, pts]) => `${club} ${pts}`).join(' · ')}</span>
          )}
          <span>🔓 Next unlock: {UNLOCKS.find((u) => level < u.level)?.label ?? 'All unlocked'} {UNLOCKS.find((u) => level < u.level) ? `(Lv ${UNLOCKS.find((u) => level < u.level)!.level})` : ''}</span>
        </div>
        {progress.leaderboard.length > 0 && (
          <div className="progress-board">
            <b>LOCAL LEADERBOARD</b>
            {progress.leaderboard.slice(0, 3).map((e, i) => (
              <span key={i}>{i + 1}. {e.label} · {e.score}</span>
            ))}
          </div>
        )}
      </div>

      <h3 className="setup-title">GAME MODE</h3>
      <div className="mode-pick-grid">
        {GAME_MODES.map((m) => (
          <button key={m.id} type="button" className={`mode-pick${gameMode === m.id ? ' mode-pick-on' : ''}`}
            onClick={() => { sound.unlock(); sound.click(); setGameMode(m.id); }}>
            <b>{m.name}</b><small>{m.desc}</small>
          </button>
        ))}
        <div className="mode-pick mode-pick-soon" aria-disabled="true">
          <b>ONLINE MULTIPLAYER</b><small>Next phase — needs realtime servers, not faked here</small>
        </div>
      </div>
      <div className="chip-row setup-env-row">
        {(['CLEAR', 'RAIN', 'FOG'] as Weather[]).map((w) => (
          <button key={w} type="button" className={`chip${weather === w ? ' chip-on' : ''}`}
            onClick={() => { sound.unlock(); sound.click(); setWeather(w); }}>
            {w === 'CLEAR' ? '☀ CLEAR' : w === 'RAIN' ? '🌧 RAIN · slippery' : '🌫 FOG · low visibility'}
          </button>
        ))}
        {ARCHETYPES.map((a) => (
          <button key={a.id} type="button" className={`chip${archetype === a.id ? ' chip-on' : ''}`}
            onClick={() => { sound.unlock(); sound.click(); setArchetype(a.id); }}>
            {a.id}<small>{a.desc}</small>
          </button>
        ))}
      </div>

      <div className="setup-grid">
        <div className="setup-col">
          <h3 className="setup-title">1 · YOUR CLUB</h3>
          <div className="club-pick-list">
            {CLUBS.map((c) => (
              <ClubCard key={c.id} club={c} label="YOU" selected={homeClub.id === c.id}
                onPick={() => { sound.unlock(); sound.click(); setHomeClub(c); if (awayClub.id === c.id) setAwayClub(CLUBS.find((x) => x.id !== c.id)!); }} />
            ))}
          </div>
        </div>
        <div className="setup-col">
          <h3 className="setup-title">2 · OPPONENT</h3>
          <div className="club-pick-list">
            {CLUBS.map((c) => (
              <ClubCard key={c.id} club={c} label="CPU" selected={awayClub.id === c.id} disabled={homeClub.id === c.id}
                onPick={() => { sound.unlock(); sound.click(); setAwayClub(c); }} />
            ))}
          </div>
        </div>
        <div className="setup-col setup-col-wide">
          <h3 className="setup-title">3 · FORMATION &amp; DIFFICULTY</h3>
          <div className="chip-row">
            {FORMATIONS.map((f) => (
              <button key={f.id} type="button" className={`chip${formation.id === f.id ? ' chip-on' : ''}`}
                onClick={() => { sound.unlock(); sound.click(); setFormation(f); }}>{f.name}</button>
            ))}
          </div>
          <div className="chip-row">
            {(Object.keys(DIFFICULTY_SETTINGS) as Difficulty[]).map((d) => (
              <button key={d} type="button" className={`chip${difficulty === d ? ' chip-on' : ''}`}
                onClick={() => { sound.unlock(); sound.click(); setDifficulty(d); }}>
                {d}<small>{DIFFICULTY_SETTINGS[d].label}</small>
              </button>
            ))}
          </div>
          <div className="setup-versus">
            <span style={{ color: homeClub.accent }}>{homeClub.name}</span>
            <b>VS</b>
            <span style={{ color: awayClub.accent }}>{awayClub.name}</span>
          </div>
          <p className="setup-note">
            Pick exactly 5 strikers below — the order you tap them fills the formation slots
            ({formation.slots.map((s) => s.role).join(' · ')}).
          </p>
        </div>
      </div>

      <h3 className="setup-title">4 · YOUR STARTING FIVE <span className="setup-count">{squad.length}/5</span></h3>
      <div className="char-grid">
        {CHARACTERS.map((c) => {
          const idx = squadIds.indexOf(c.id);
          const picked = idx >= 0;
          return (
            <button key={c.id} type="button" onClick={() => toggleChar(c.id)} aria-pressed={picked}
              className={`char-card${picked ? ' char-picked' : ''}${!picked && squadIds.length >= 5 ? ' char-dim' : ''}`}>
              {picked && <span className="char-slot">{formation.slots[idx]?.role ?? ''}</span>}
              <span className="char-avatar" style={{ background: `linear-gradient(160deg, ${c.hair} 0 42%, ${c.skin} 43% 100%)` }}>
                <b>{c.number}</b>
              </span>
              <b className="char-name">{c.name}</b>
              <small className="char-title">{c.title} · {c.role}</small>
              <span className="char-stats">
                <i>PAC {c.pace}</i><i>SHO {c.shot}</i><i>PAS {c.pass}</i><i>FLR {c.flair}</i>
              </span>
              <small className="char-quote">“{c.quote}”</small>
            </button>
          );
        })}
      </div>

      {notice && <p className="setup-notice" role="status">{notice}</p>}
      <div className="setup-actions">
        <button type="button" className="primary-btn kickoff-btn" disabled={!ready} onClick={start}>
          {ready ? '⚽ KICK OFF' : `PICK ${5 - squad.length} MORE`}
        </button>
        <span className="setup-controls-hint">
          Joystick / WASD move · hold SHOOT to charge · PASS aims with your movement · SKILL to burst past · SHIFT sprint
        </span>
      </div>
    </section>
  );
}
