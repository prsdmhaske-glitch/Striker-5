'use client';
import { useState, type CSSProperties } from 'react';
import GameCanvas from '../components/GameCanvas';
import { Activity, Award, ChevronRight, CirclePlay, Crown, Flame, Gamepad2, Globe2, Menu, Shield, ShoppingBag, Swords, Users, X } from 'lucide-react';

const clubs = [
  { name: 'Harbour FC', league: 'NOVARA PREMIER', rating: 84, color: '#16c784', record: 'W  W  D  W  L' },
  { name: 'Royal Comets', league: 'CALIDIA DIVISION ONE', rating: 82, color: '#a78bfa', record: 'W  D  W  W  W' },
  { name: 'Ironbridge', league: 'VESPERA SUPERLIGA', rating: 80, color: '#f59e0b', record: 'L  W  W  D  W' },
];
const nav = [{ label:'PLAY', icon:CirclePlay },{ label:'SQUAD', icon:Users },{ label:'CLUBS', icon:Shield },{ label:'LEAGUES', icon:Globe2 },{ label:'STORE', icon:ShoppingBag }];
export default function Home() {
  const [active, setActive] = useState('PLAY');
  const [mode, setMode] = useState('QUICK MATCH');
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [playing, setPlaying] = useState(false);
  const start = () => { setActive('PLAY'); setPlaying(true); setToast(''); window.setTimeout(()=>document.getElementById('match')?.scrollIntoView({ behavior:'smooth', block:'start' }), 50); };
  return <main className="shell">
    <header className="topbar">
      <button className="mobile-menu icon-btn" onClick={()=>setMenuOpen(!menuOpen)} aria-label="Toggle navigation">{menuOpen?<X/>:<Menu/>}</button>
      <a className="brand" href="#home"><span className="brand-mark">S<span>5</span></span><span>STRIKER<small>FOOTBALL CLUB</small></span></a>
      <nav className={menuOpen?'nav open':'nav'}>{nav.map(({label,icon:Icon})=><button key={label} className={active===label?'nav-item selected':'nav-item'} onClick={()=>{setActive(label);setMenuOpen(false)}}><Icon size={16}/>{label}</button>)}</nav>
      <div className="account"><div className="online-dot"/><span>GUEST PLAYER</span><div className="avatar">S5</div></div>
    </header>
    <section className="hero" id="home">
      <div className="hero-copy"><div className="eyebrow"><span/> THE PITCH IS YOURS</div><h1>OWN<br/><em>THE GAME.</em></h1><p>Five a side. No excuses. Build your squad, take your club to the top and make every touch count.</p><div className="hero-actions"><button className="primary-btn" onClick={start}><CirclePlay size={18}/> PLAY NOW <ChevronRight size={17}/></button><button className="ghost-btn" onClick={()=>setToast('Joystick/WASD move · hold SHOOT to charge · X pass · C through · Z skills · F finesse · SHIFT sprint. Full guide is on the team-selection screen.')}>HOW TO PLAY <span>↗</span></button></div></div>
      <div className="hero-art"><div className="stadium-glow"/><div className="pitch-lines"><div className="center-circle"/><div className="half-line"/><div className="box left-box"/><div className="box right-box"/></div><div className="player p1">S5</div><div className="player p2">S5</div><div className="player p3">S5</div><div className="ball">⚽</div><div className="art-caption"><b>5v5</b><span>THE NEW<br/>FOOTBALL</span></div></div>
      <div className="hero-index">01 <span>/</span> 07</div>
    </section>
    {playing && <div id="match"><GameCanvas mode={mode} onExit={()=>setPlaying(false)} /></div>}
    <section className="content-grid">
      <div className="main-column">
        <div className="section-head"><div><div className="eyebrow">MATCH CENTRE</div><h2>CHOOSE YOUR <em>BATTLE.</em></h2></div><span className="live-tag"><i/> SEASON ZERO</span></div>
        <div className="mode-grid">
          {([['QUICK MATCH','Find your next opponent.','⚡','FAST PLAY'],['RANKED MATCH','Climb the global ladder.','🏆','COMPETITIVE'],['PRIVATE ROOM','Bring your own squad.','🔐','PLAY FRIENDS'],['CO-OP VS AI','Five together. One mission.','🤝','TEAM UP']] as const).map(([name,desc,emoji,tag])=><button key={name} onClick={()=>{setMode(name);setToast(name==='PRIVATE ROOM'||name==='CO-OP VS AI' ? `${name} needs realtime multiplayer servers — next phase, not faked. Quick/Ranked vs AI + 6 modes are live in Play Now.` : `${name} selected. Press Play Now — pick clubs, your Egoist Five, mode, weather and difficulty.`)}} className={mode===name?'mode-card mode-active':'mode-card'}><div className="mode-top"><span>{emoji}</span><small>{tag}</small></div><b>{name}</b><p>{desc}</p><div className="mode-arrow"><ChevronRight size={17}/></div></button>)}
        </div>
        <div className="section-head clubs-head"><div><div className="eyebrow">THE WORLD OF STRIKER</div><h2>CLUBS TO <em>WATCH.</em></h2></div><button className="text-link" onClick={()=>setActive('CLUBS')}>EXPLORE ALL <ChevronRight size={15}/></button></div>
        <div className="club-list">{clubs.map((club,i)=><div className="club-row" key={club.name}><div className="club-crest" style={{'--club':club.color} as CSSProperties}>{club.name.split(' ').map(x=>x[0]).join('')}</div><div className="club-info"><b>{club.name}</b><small>{club.league}</small></div><div className="form">{club.record.split('  ').map((v,j)=><i key={j} className={v==='W'?'win':v==='D'?'draw':'loss'}>{v}</i>)}</div><div className="club-rating"><small>OVR</small><b>{club.rating}</b></div><ChevronRight className="club-chevron" size={17}/></div>)}</div>
      </div>
      <aside className="side-column"><div className="profile-card"><div className="card-top"><span>YOUR CAREER</span><Award size={17}/></div><div className="profile-avatar">S5</div><h3>ROOKIE</h3><p>Every legend starts somewhere.</p><div className="xp-line"><span>LEVEL 01</span><span>0 / 500 XP</span></div><div className="xp-track"><i/></div><button className="card-link" onClick={()=>setToast('Create your player in Phase 6.')}>BUILD YOUR PLAYER <ChevronRight size={15}/></button></div>
        <div className="event-card"><div className="event-kicker"><Flame size={14}/> COMING SOON</div><h3>SEASON<br/><em>ZERO.</em></h3><p>A new era of five-a-side football is about to begin.</p><div className="event-bottom"><span>PRE-SEASON</span><span>01 / 07</span></div></div>
        <div className="stats-strip"><div><Activity size={16}/><b>5v5</b><small>FORMAT</small></div><div><Gamepad2 size={16}/><b>3–8</b><small>MIN MATCHES</small></div><div><Crown size={16}/><b>∞</b><small>GLORY</small></div></div>
      </aside>
    </section>
    <footer><span>© 2027 STRIKER 5</span><span>BUILT FOR THE LOVE OF THE GAME.</span><span>ORIGINAL FICTIONAL FOOTBALL UNIVERSE</span></footer>
    {toast&&<div className="toast"><Swords size={16}/>{toast}<button onClick={()=>setToast('')}><X size={14}/></button></div>}
  </main>;
}
