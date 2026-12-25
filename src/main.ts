import '@fontsource-variable/grenze-gotisch';
import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import './style.css';
import { Sound } from './audio';
import { PERKS, type PerkId } from './game/perks';
import { INTRO, MAX_WARDS, Sim, WAVES, type Kind } from './game/sim';
import { countOf, ESSENCES, essenceOf, isElement, isNumber, isShape, nextSigns, SPELL_IDS, spellFor, SPELLS, type SpellId } from './game/spells';
import { World } from './render/world';
import { Decoder } from './signs/decoder';
import { HAND_BONES, SIGNS, mixLandmarks, poseToLandmarks, POSES, REST_POSE, SIGN_TIPS, type Sign, type Vec3 } from './signs/hand';
import type { Sample } from './signs/model';
import { assess, loadSamples, personalize, saveSamples } from './signs/personal';
import { NONE } from './signs/synthetic';
import { HandTracker } from './signs/tracker';
import { drawHand, VIEW_TURN } from './ui/drawHand';

const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;
const screen = $('#screen'), hud = $('#hud'), floaters = $('#floaters'), live = $('#live');
const GUIDE = Object.fromEntries(SIGNS.map((l) => [l, poseToLandmarks(POSES[l])])) as Record<Sign, Vec3[]>;
const REST = poseToLandmarks(REST_POSE);
/** Keyboard stand-ins for the signs. */
const KEYS: Record<string, Sign> = { F: 'Fire', W: 'Water', E: 'Earth', A: 'Air', T: 'Thunder', I: 'Ice', 2: 'Two', 3: 'Three', S: 'Shoot', D: 'Wall', V: 'Wave', X: 'Trap' };
const keyFor = (s: Sign) => Object.keys(KEYS).find((k) => KEYS[k] === s)!;
const colorOf = (signs: Sign[]) => { const e = signs.filter(isElement); return e.length ? ESSENCES[essenceOf(e)].color : '#ffd9a0'; };
const isSign = (s: string): s is Sign => (SIGNS as readonly string[]).includes(s);

const store = {
  get<T>(k: string, or: T): T { try { return (JSON.parse(localStorage.getItem('spellhand2.' + k) ?? 'null') as T) ?? or; } catch { return or; } },
  set(k: string, v: unknown) { try { localStorage.setItem('spellhand2.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
const settings = store.get('settings', { left: false, relaxed: false, muted: false, endless: false });

let samples = loadSamples();
const world = new World($<HTMLCanvasElement>('#world'));
const sound = new Sound();
sound.muted = settings.muted;
const tracker = new HandTracker(personalize(samples));
const decoder = new Decoder();

type Mode = 'title' | 'lab' | 'record' | 'learn' | 'watch' | 'fight' | 'perk' | 'paused' | 'over';
let mode: Mode = 'title';
let useCamera = false;
let sim = new Sim();
/** The finished spell, gathering strength for as long as its shape is held. */
let charging: { ms: number; away: number } | null = null;
let lesson = 0;
let choices: PerkId[] = [];
let met = new Set<Kind>();
let intro = { text: '', until: 0 };
let typed: Sign[] = [];
let found = new Set<SpellId>();
let unseen = 0;
let foundText: HTMLElement | null = null;
let idle = 0;
let resume: Mode = 'fight';
let playSeconds = 0;
let letterTimes: Partial<Record<Sign, number[]>> = {};
let lastLetterAt = 0;
let onFrame: ((dt: number) => void) | null = null;
let hudKey = '';
let posed: Vec3[] = REST;
let poseTarget: Vec3[] = REST;

const show = (html: string) => { screen.innerHTML = html; screen.scrollTop = 0; drawGuides(screen); };
const on = (sel: string, fn: () => void) => $(sel, screen).addEventListener('click', () => { sound.unlock(); fn(); });
/** Any <canvas data-hand="A"> becomes a picture of that sign. */
function drawGuides(root: ParentNode) {
  root.querySelectorAll<HTMLCanvasElement>('canvas[data-hand]').forEach((c) => { const l = c.dataset.hand!; drawHand(c, isSign(l) ? GUIDE[l] : REST, !settings.left, isSign(l) ? VIEW_TURN[l] : undefined); });
}
const hand = (l: string) => `<canvas data-hand="${l}" role="img" aria-label="Hand sign for ${l}. ${isSign(l) ? SIGN_TIPS[l] : ''}"></canvas>`;

// ---------- title ----------

function title() {
  mode = 'title'; onFrame = null; hud.hidden = true; tracker.stop(); world.clear(); world.setHand(null); world.setWards(MAX_WARDS);
  const best = store.get<number>('best2', 0);
  show(`<section class="title">
    <h1>Spellhand</h1>
    <p>Cast spells with your hands. Sign an element, then a shape. Fuse two elements to find all 84.</p>
    <div class="demo">${(['Fire', 'Water', 'Wall'] as const).map((l, i) => `${i ? '<span class="plus">+</span>' : ''}<figure>${hand(l)}<figcaption>${l}</figcaption></figure>`).join('')}</div>
    <div class="row"><button class="main" id="cam">Play with camera</button><button id="keys">Play with keyboard</button><button id="learn">Tutorial</button><button id="lab">Check my signs</button></div>
    <p class="error" id="err" role="alert" hidden></p>
    <div>
      <label class="toggle"><input type="checkbox" id="left" ${settings.left ? 'checked' : ''}>Left-handed</label>
      <label class="toggle"><input type="checkbox" id="slow" ${settings.relaxed ? 'checked' : ''}>Slower enemies</label>
      <label class="toggle"><input type="checkbox" id="endless" ${settings.endless ? 'checked' : ''}>Endless waves</label>
      <label class="toggle"><input type="checkbox" id="mute" ${settings.muted ? 'checked' : ''}>Mute</label>
    </div>
    <p class="fine">Your video is read on this device and never uploaded.${best ? ` Best score: ${best.toLocaleString()}.` : ''}</p>
  </section>`);
  const bind = (id: string, key: 'left' | 'relaxed' | 'muted' | 'endless') => $<HTMLInputElement>(id).addEventListener('change', (e) => {
    settings[key] = (e.target as HTMLInputElement).checked; store.set('settings', settings); sound.setMuted(settings.muted); drawGuides(screen);
  });
  bind('#left', 'left'); bind('#slow', 'relaxed'); bind('#mute', 'muted'); bind('#endless', 'endless');
  on('#cam', () => void withCamera('#cam', () => newGame(true)));
  on('#keys', () => newGame(false));
  on('#learn', tutorial);
  on('#lab', () => void withCamera('#lab', lab));
}

async function withCamera(button: string, then: () => void) {
  const b = $<HTMLButtonElement>(button), label = b.textContent, err = $('#err');
  b.disabled = true; b.textContent = 'Starting camera…'; err.hidden = true;
  try { await tracker.start(); if (mode === 'title') then(); else tracker.stop(); }
  catch (e) {
    if (mode !== 'title') return;
    const name = e instanceof DOMException ? e.name : '';
    err.textContent = name === 'NotAllowedError' ? 'Camera access is blocked. Allow it in your browser’s site settings, then try again, or play with the keyboard.'
      : name === 'NotFoundError' ? 'No camera found. Connect one and try again, or play with the keyboard.'
      : name === 'NotReadableError' ? 'Another app is using the camera. Close it and try again.'
      : 'Hand tracking couldn’t load. Check your connection and try again, or play with the keyboard.';
    err.hidden = false; b.disabled = false; b.textContent = label;
    console.error(e);
  }
}

// ---------- sign check and personal training ----------

function mountVideo(into: HTMLElement) { into.prepend(tracker.video); void tracker.video.play().catch(() => {}); }

function drawSkeleton(c: HTMLCanvasElement) {
  c.width = 320; c.height = 240;
  const g = c.getContext('2d')!, p = tracker.latest?.screen;
  if (!p) return;
  g.strokeStyle = g.fillStyle = '#ffb45e'; g.lineWidth = 2.5;
  for (const [a, b] of HAND_BONES) { g.beginPath(); g.moveTo(p[a][0] * 320, p[a][1] * 240); g.lineTo(p[b][0] * 320, p[b][1] * 240); g.stroke(); }
  for (const q of p) { g.beginPath(); g.arc(q[0] * 320, q[1] * 240, 3.5, 0, 7); g.fill(); }
}

function lab() {
  mode = 'lab';
  show(`<div class="scrim"><section class="panel">
    <div class="head"><h2>Check my signs</h2><div class="row"><button id="back">Back</button><button class="main" id="play">Play</button></div></div>
    <div class="lab">
      <div><div class="view" id="view"><canvas id="skel"></canvas></div><p class="tip" id="say">Hold up a hand, palm facing the camera.</p>
        <p class="fine">${samples.length ? 'Trained on your hand.' : 'If signs are misread, train the game on your own hand. It takes about a minute.'}</p>
        <div class="row" style="margin-top:.8rem"><button id="train">${samples.length ? 'Train again' : 'Train on my hand'}</button>${samples.length ? '<button id="forget">Forget training</button>' : ''}</div></div>
      <div class="signs">${SIGNS.map((l) => `<div class="sign" data-l="${l}">${hand(l)}<b>${l}</b><div class="meter"><i></i></div></div>`).join('')}</div>
    </div></section></div>`);
  mountVideo($('#view'));
  on('#back', title); on('#play', () => newGame(true)); on('#train', () => void record());
  if (samples.length) on('#forget', () => { samples = []; saveSamples(samples); tracker.weights = personalize(samples); lab(); });
  const cells = SIGNS.map((l) => $(`[data-l=${l}]`, screen)), skel = $<HTMLCanvasElement>('#skel'), say = $('#say');
  onFrame = () => {
    drawSkeleton(skel);
    const p = tracker.latest?.probs, top = p ? p.indexOf(Math.max(...p)) : -1;
    cells.forEach((c, i) => {
      $('i', c).style.transform = `scaleX(${p?.[i] ?? 0})`;
      const hit = i === top && (p?.[i] ?? 0) > 0.75; c.classList.toggle('hit', hit); if (hit) c.classList.add('seen');
    });
    const text = !p ? 'Hold up a hand, palm facing the camera.' : top === NONE || p[top] < 0.75 ? 'I see your hand, but not one of these signs.' : `That looks like ${SIGNS[top]}.`;
    if (say.textContent !== text) say.textContent = text;
  };
}

async function record() {
  mode = 'record';
  const taken: Sample[] = [], steps = [...SIGNS, '-'] as const;
  let cancelled = false;
  show(`<div class="scrim"><section class="panel">
    <div class="head"><h2 id="name"></h2><button id="cancel">Cancel</button></div>
    <div class="lab"><div><div class="view" id="view"><canvas id="skel"></canvas><div class="count" id="count"></div></div><div class="meter"><i id="bar"></i></div></div>
    <div><canvas class="large" id="guide" data-hand="A"></canvas><p class="tip" id="tip"></p></div></div></section></div>`);
  mountVideo($('#view'));
  on('#cancel', () => { cancelled = true; lab(); });
  const skel = $<HTMLCanvasElement>('#skel');
  let frame: (() => void) | null = null;
  onFrame = () => { drawSkeleton(skel); frame?.(); };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (const [i, step] of steps.entries()) {
    $('#name').innerHTML = step === '-' ? 'Anything else' : `Sign <span class="plain">${step}</span>`;
    $('#tip').textContent = step === '-' ? 'Open and close your hand, point, wave. Show anything except the twelve signs.' : SIGN_TIPS[step] + ' Tilt it a little while recording.';
    const guide = $<HTMLCanvasElement>('#guide'); guide.dataset.hand = step; drawGuides(screen);
    $('#bar').style.transform = 'scaleX(0)';
    for (const n of i ? [2, 1] : [3, 2, 1]) { $('#count').textContent = String(n); await wait(750); if (cancelled) return; }
    $('#count').textContent = '';
    let got = 0;
    await new Promise<void>((done) => {
      const poll = setInterval(() => { if (cancelled) { clearInterval(poll); done(); } }, 200);
      frame = () => {
        if (!tracker.latest) { $('#count').textContent = '?'; return; }
        $('#count').textContent = '';
        taken.push({ x: tracker.latest.features, y: i });
        $('#bar').style.transform = `scaleX(${++got / 50})`;
        if (got >= 50) { frame = null; clearInterval(poll); sound.letter(i % 4); done(); }
      };
    });
    if (cancelled) return;
  }
  $('#name').textContent = 'Learning your hand…';
  await wait(60);
  const r = assess(taken);
  samples = taken; saveSamples(samples); tracker.weights = personalize(samples);
  if (cancelled) return;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  onFrame = null;
  show(`<div class="scrim"><section class="panel small"><h2>Trained on your hand</h2>
    <dl class="stats"><div><dt>Before</dt><dd>${pct(r.before)}</dd></div><div><dt>After</dt><dd>${pct(r.after)}</dd></div></dl>
    <p class="fine">Accuracy on ${r.count} camera frames kept out of training. They come from the same recording, so expect a little less in play.</p>
    <div class="row"><button class="main" id="play">Play</button><button id="again">Check my signs</button></div></section></div>`);
  on('#play', () => newGame(true)); on('#again', lab);
}

// ---------- game flow ----------

function newGame(camera: boolean) {
  useCamera = camera;
  if (!camera) tracker.stop();
  sim = new Sim(settings.relaxed ? 0.65 : 1, settings.endless ? 'endless' : 'siege');
  playSeconds = 0; letterTimes = {}; found = new Set(); met = new Set(); intro = { text: '', until: 0 };
  world.clear(); buildHud(); fight(0);
}

function fight(i: number) {
  clearWord();
  mode = 'fight'; onFrame = null; screen.innerHTML = ''; hud.hidden = false; hudKey = '';
  if (useCamera) mountVideo($('.view', hud));
  sim.startWave(i);
  float(`Wave ${i + 1}`, innerWidth / 2, innerHeight * 0.3, '#f6ead0', true);
}

/** Between waves: pick one of three upgrades by holding up one, two or three fingers. */
const PICKS: Sign[] = ['Shoot', 'Two', 'Three'];
function choosePerk(next: number) {
  clearWord();
  choices = sim.offer();
  if (!choices.length) { fight(next); return; }
  mode = 'perk';
  show(`<div class="scrim"><section class="panel"><div><h2>Choose an upgrade</h2><p class="fine">${useCamera ? 'Hold up the sign under the one you want.' : 'Press 1, 2 or 3, or click one.'} It lasts for this run.</p></div>
    <div class="perks">${choices.map((p, i) => `<button class="perk" data-p="${p}"><b>${PERKS[p].name}</b><span>${PERKS[p].does}</span>${useCamera ? hand(PICKS[i]) : `<kbd>${i + 1}</kbd>`}<div class="meter"><i></i></div></button>`).join('')}</div></section></div>`);
  live.textContent = `Choose an upgrade: ${choices.map((p, i) => `${i + 1}, ${PERKS[p].name}`).join('; ')}.`;
  const cards = [...screen.querySelectorAll<HTMLElement>('.perk')];
  cards.forEach((c, i) => c.addEventListener('click', () => takePerk(i)));
  onFrame = () => cards.forEach((c, i) => ($('i', c).style.transform = `scaleX(${decoder.current === PICKS[i] ? decoder.progress : 0})`));
}
function takePerk(i: number) {
  if (mode !== 'perk' || !choices[i]) return;
  sim.take(choices[i]); sound.pick();
  live.textContent = `${PERKS[choices[i]].name} chosen`;
  fight(sim.wave + 1);
}

// ---------- tutorial ----------

interface Lesson { signs: Sign[]; note: string; keep?: boolean; hold?: boolean }
const LESSONS: Lesson[] = [
  { signs: ['Fire', 'Shoot'], note: 'Sign an element, then a shape. The shape casts the spell.' },
  { signs: ['Earth', 'Wall'], note: 'Walls hold foes back and stop arrows.' },
  { signs: ['Water', 'Wave'], note: 'Waves sweep the whole path, so everyone gets soaked.' },
  { signs: ['Fire', 'Wave'], note: 'Those foes are still soaked. Fire will scald them.', keep: true },
  { signs: ['Thunder', 'Trap'], note: 'Traps wait on the ground until a foe steps on one.' },
  { signs: ['Ice', 'Two', 'Shoot'], note: 'Add a number before the shape to cast it more than once.' },
  { signs: ['Air', 'Three', 'Shoot'], note: 'Three casts are weaker each, but hit more foes.' },
  { signs: ['Fire', 'Water', 'Shoot'], note: 'Sign two elements to fuse them into something new.' },
  { signs: ['Earth', 'Shoot'], note: 'Keep holding the last sign to charge the spell.', hold: true },
];

function tutorial() {
  show(`<div class="scrim"><section class="panel small"><h2>Tutorial</h2><p>Nine short lessons that cover all twelve signs. Nothing can hurt you here.</p>
    <p class="error" id="err" role="alert" hidden></p>
    <div class="row"><button class="main" id="cam">Use camera</button><button id="keys">Use keyboard</button><button id="back">Back</button></div></section></div>`);
  const begin = (camera: boolean) => { useCamera = camera; world.clear(); teach(0); };
  on('#cam', () => void withCamera('#cam', () => begin(true))); on('#keys', () => begin(false)); on('#back', title);
}

function teach(i: number) {
  clearWord();
  lesson = i;
  const l = LESSONS[i];
  if (!l) { graduate(); return; }
  if (!l.keep) { world.clear(); sim = new Sim(1, 'practice'); sim.startWave(0, [['husk', 0, 0], ['husk', -4, 0], ['husk', 4, 0]]); sim.update(0.01); sim.drain().forEach((e) => world.handle(e)); }
  mode = 'learn'; hud.hidden = true;
  const s = spellFor(l.signs)!, steps = l.signs;
  show(`<div class="scrim learn"><section class="panel" style="--c:${s.color}">
    <div class="head"><div><h2>${s.name}</h2><p>${l.note}</p></div><p class="fine">Lesson ${i + 1} of ${LESSONS.length}</p></div>
    <div class="word">${steps.map((l) => `<figure>${hand(l)}<figcaption>${l}</figcaption><div class="meter"><i></i></div></figure>`).join('')}</div>
    <div class="head"><p class="tip" id="tip"></p><div class="row"><button id="skip">Skip</button><button id="quit">Quit</button></div></div></section></div>`);
  on('#quit', title); on('#skip', () => { if (mode === 'learn') teach(LESSONS[i + 1]?.keep ? i + 2 : i + 1); });
  live.textContent = `Lesson ${i + 1}: ${s.name}. Sign ${steps.join(', then ')}.`;
  const figs = [...screen.querySelectorAll<HTMLElement>('.word figure')], tip = $('#tip');
  onFrame = () => {
    figs.forEach((f, k) => {
      const last = k === steps.length - 1, full = l.hold && last && charging ? chargeLevel() : k < typed.length ? 1 : k === typed.length ? decoder.progress : 0;
      f.classList.toggle('done', k < typed.length); f.classList.toggle('now', k === typed.length || (last && !!charging));
      $('i', f).style.transform = `scaleX(${full})`;
    });
    const n = steps[typed.length] as Sign | undefined;
    const say = charging ? (l.hold ? 'Hold it… now let go.' : '') : !n ? '' : useCamera ? (tracker.latest ? SIGN_TIPS[n] : 'Hold your hand up where the camera can see it.') : `Press ${l.hold && isShape(n) ? 'and hold ' : ''}${keyFor(n)} for ${n}. ${SIGN_TIPS[n]}`;
    if (tip.textContent !== say) tip.textContent = say;
  };
}

function graduate() {
  mode = 'over'; onFrame = null; world.clear();
  show(`<div class="scrim"><section class="panel"><h2>You’re ready</h2><p>Chain these for big damage. Mix up your spells, because repeating one wears it out.</p>
    <dl class="chains">${[['Scald', 'Water, then Fire'], ['Conduct', 'Water, then Thunder'], ['Freeze and Shatter', 'Water, then Ice, then Earth'], ['Baked and Crumble', 'Water + Earth, then Fire, then Earth'], ['Firestorm', 'Fire, then Air']].map(([n, how]) => `<div><dt>${n}</dt><dd>${how}</dd></div>`).join('')}</dl>
    <div class="row"><button class="main" id="play">Play</button><button id="home">Main menu</button></div></section></div>`);
  on('#play', () => newGame(useCamera)); on('#home', title);
}

function pause() {
  if (mode !== 'fight') return;
  resume = mode; mode = 'paused'; clearWord();
  show(`<div class="scrim"><section class="panel small"><h2>Paused</h2><div class="row"><button class="main" id="go">Resume</button><button id="restart">Restart</button><button id="quit">Quit</button></div></section></div>`);
  $('#go').focus();
  on('#go', unpause); on('#restart', () => newGame(useCamera)); on('#quit', title);
}
function unpause() { mode = resume; screen.innerHTML = ''; }

function finish(won: boolean) {
  mode = 'over'; hud.hidden = true; onFrame = null; clearWord(); sound.fanfare(won);
  const best = store.get<number>('best2', 0), record = sim.score > best;
  if (record) store.set('best2', sim.score);
  const slow = Object.entries(letterTimes).map(([l, t]) => [l, t.reduce((a, b) => a + b, 0) / t.length] as const).sort((a, b) => b[1] - a[1])[0];
  const letters = Object.values(letterTimes).reduce((n, t) => n + t.length, 0) + sim.casts;
  show(`<div class="scrim"><section class="panel"><h2>${won ? 'The siege is broken' : `The wards fell on wave ${sim.wave + 1}`}</h2>
    <dl class="stats"><div><dt>${record ? 'New best score' : 'Score'}</dt><dd>${sim.score.toLocaleString()}</dd></div><div><dt>Longest chain</dt><dd>${sim.bestCombo}</dd></div><div><dt>Spells cast</dt><dd>${sim.casts}</dd></div><div><dt>Spells found</dt><dd>${found.size} of ${SPELL_IDS.length}</dd></div><div><dt>Signs a minute</dt><dd>${Math.round(letters / Math.max(0.1, playSeconds / 60))}</dd></div></dl>
    ${slow ? `<p>Your slowest sign was <strong>${slow[0]}</strong>, at ${slow[1].toFixed(1)} seconds. ${SIGN_TIPS[slow[0] as Sign]}</p>` : ''}
    <div class="row"><button class="main" id="again">Play again</button><button id="home">Main menu</button></div></section></div>`);
  on('#again', () => newGame(useCamera)); on('#home', title);
}

// ---------- spelling ----------

const validNext = (): Set<Sign> => (charging ? new Set() : mode === 'learn' ? new Set(LESSONS[lesson].signs.slice(typed.length, typed.length + 1)) : mode === 'perk' ? new Set(PICKS.slice(0, choices.length)) : nextSigns(typed));

function accept(l: Sign) {
  if (mode === 'perk') { takePerk(PICKS.indexOf(l)); return; }
  const now = performance.now();
  if (typed.length) (letterTimes[l] ??= []).push((now - lastLetterAt) / 1000);
  lastLetterAt = now; idle = 0;
  typed = [...typed, l];
  sound.letter(typed.length - 1); world.letterAccepted(colorOf(typed));
  live.textContent = l;
  if (isShape(l)) charging = { ms: 0, away: 0 };
}

/** 0 to 1. The first moment is free, so quick casts stay quick. */
const chargeLevel = () => (charging ? Math.min(1, Math.max(0, (charging.ms - 180) / (sim.perks.has('overcharge') ? 450 : 900))) : 0);

/** Let go of the shape: the spell flies. */
function release() {
  const spell = spellFor(typed), charge = chargeLevel(), count = countOf(typed);
  if (!charging || !spell) return;
  charging = null; world.setCharge(0, spell.color);
  if (mode === 'learn' && LESSONS[lesson].hold && charge < 0.6) { clearWord(); reject(); float('Hold it a little longer', innerWidth / 2, innerHeight * 0.2, spell.color, true); return; }
  if (mode === 'learn') {
    mode = 'watch'; onFrame = null; $('.learn').classList.add('away');
    sound.cast(spell.id, charge); sim.cast(spell.id, count, charge); clearWord();
    const s = sim; setTimeout(() => { if (mode === 'watch' && sim === s) teach(lesson + 1); }, 2300);
    return;
  }
  const worn = sim.freshness(spell.id) < 1;
  sound.cast(spell.id, charge); sim.cast(spell.id, count, charge); clearWord();
  live.textContent = `${spell.name} cast`;
  if (!found.has(spell.id)) { found.add(spell.id); foundText?.remove(); foundText = float(`New spell: ${spell.name}`, innerWidth / 2, innerHeight * 0.17, spell.color, true); }
  else if (worn) { foundText?.remove(); foundText = float('Worn out: try another spell', innerWidth / 2, innerHeight * 0.17, '#a9b9c2', true); }
}
function clearWord() { typed = []; idle = 0; charging = null; world.setCharge(0, '#ffffff'); decoder.reset(); }
function reject() { sound.fizzle(); const s = hud.querySelector('.spelling'); s?.classList.remove('bad'); void (s as HTMLElement | null)?.offsetWidth; s?.classList.add('bad'); }

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (mode === 'fight') pause(); else if (mode === 'paused') unpause(); return; }
  if (mode === 'perk' && '123'.includes(e.key)) { takePerk(+e.key - 1); return; }
  if (useCamera || (mode !== 'fight' && mode !== 'learn') || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  if (charging) return;
  if (e.key === 'Backspace') { clearWord(); return; }
  const l = KEYS[e.key.toUpperCase()];
  if (!l) return;
  poseTarget = GUIDE[l];
  if (validNext().has(l)) accept(l); else reject();
});
addEventListener('keyup', (e) => { if (!useCamera && charging && KEYS[e.key.toUpperCase()] === typed.at(-1)) release(); });
addEventListener('pointerup', () => { if (!useCamera && charging) release(); });
addEventListener('blur', () => { if (!useCamera && charging) release(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---------- hud ----------

function buildHud() {
  hud.innerHTML = `<div class="hurt"></div><div class="top"><div class="wave"></div><div><div class="score"></div><div class="score combo"></div></div></div>
    <div class="book"></div>${useCamera ? '<div class="cam"><div class="view"><canvas></canvas></div><p></p></div>' : ''}<div class="spelling" style="--c:#ffd9a0"></div>`;
  $('.spelling', hud).addEventListener('pointerdown', (e) => { // tapping works too, for phones without a keyboard
    const l = (e.target as HTMLElement).closest<HTMLElement>('.next')?.dataset.l;
    if (!useCamera && l && isSign(l) && validNext().has(l)) { poseTarget = GUIDE[l]; accept(l); }
  });
}

/** What signing `l` next would do. */
function outcome(l: Sign): string {
  const spell = spellFor([...typed, l]);
  if (spell) return spell.name;
  if (isNumber(l)) return l === 'Two' ? 'Cast twice' : 'Cast 3 times';
  return typed.length && isElement(l) ? essenceOf([...typed.filter(isElement), l]) : '';
}
const worn = (l: Sign) => { const spell = spellFor([...typed, l]); return !!spell && sim.freshness(spell.id) < 1; };

const HINTS = [
  { status: 'stone', text: 'Baked foe: crumble it with Earth' },
  { status: 'frozen', text: 'Frozen foe: shatter it with Earth' },
  { status: 'muddy', text: 'Muddy foe: bake it with Fire' },
  { status: 'wet', text: 'Soaked foe: use Fire, Ice or Thunder' },
] as const;

function card(l: Sign) {
  return `<button class="next ${worn(l) ? 'worn' : ''}" data-l="${l}" tabindex="-1">${hand(l)}<strong>${l}${useCamera ? '' : `<kbd>${keyFor(l)}</kbd>`}</strong><span>${outcome(l)}</span><div class="meter"><i></i></div></button>`;
}

function updateHud() {
  $('.score', hud).textContent = sim.score.toLocaleString();
  $('.combo', hud).textContent = sim.combo ? `Chain ×${sim.combo}` : '';
  $('.combo', hud).style.opacity = String(0.35 + sim.comboTimeLeft * 0.65);
  const hint = performance.now() < intro.until ? intro.text : (HINTS.find((h) => sim.enemies.some((e) => e.status[h.status] > 0.8))?.text ?? '');
  const key = [typed.join(), !!charging, sim.wave, sim.wards, found.size, sim.recent.join(), sim.perks.size, hint].join('|');
  if (key !== hudKey) { // rebuild only when something visible changed
    hudKey = key;
    $('.wave', hud).innerHTML = `Wave ${sim.wave + 1}${sim.endless ? '' : ` of ${WAVES.length}`}<small>${sim.wards} of ${MAX_WARDS} wards standing</small>`;
    $('.book', hud).innerHTML = (hint ? `<p class="hint">${hint}</p>` : '') + `<p class="found">${found.size} of ${SPELL_IDS.length} spells found</p>` + [...sim.perks].map((p) => `<div class="spell"><b>${PERKS[p].name}</b><span>${PERKS[p].does}</span></div>`).join('');
    const box = $('.spelling', hud), next = [...validNext()], spell = spellFor(typed);
    const label = spell ? spell.name : typed.length ? essenceOf(typed.filter(isElement)) : '', times = countOf(typed);
    box.style.setProperty('--c', colorOf(typed));
    const rows = typed.length ? [next.filter(isElement), next.filter((l) => !isElement(l))] : [next];
    box.innerHTML = (label ? `<div class="typed">${label}${times > 1 ? ` ×${times}` : ''}${charging ? '<div class="meter charge"><i></i></div><small>Hold to charge</small>' : ''}</div>` : '')
      + `<div class="rows">${rows.filter((r) => r.length).map((r) => `<div class="cards">${r.map(card).join('')}</div>`).join('')}</div>`;
    drawGuides(hud);
  }
  if (charging) $('.charge i', hud).style.transform = `scaleX(${chargeLevel()})`;
  hud.querySelectorAll<HTMLElement>('.next').forEach((n) => ($('i', n).style.transform = `scaleX(${decoder.current === n.dataset.l ? decoder.progress : 0})`));
  if (useCamera) {
    drawSkeleton($<HTMLCanvasElement>('.view canvas', hud));
    const p = tracker.latest?.probs, top = p ? p.indexOf(Math.max(...p)) : -1;
    $('.cam p', hud).textContent = !p ? 'No hand in view' : top === NONE ? 'Reading…' : `Seeing ${SIGNS[top]}`;
  }
}

function float(text: string, x: number, y: number, color: string, big = false) {
  const el = document.createElement('div');
  el.className = 'float' + (big ? ' big' : ''); el.textContent = text; el.style.cssText = `left:${x}px;top:${y}px;color:${color}`;
  floaters.append(el); setTimeout(() => el.remove(), 1500);
  return el;
}

// ---------- main loop ----------

/** The live hand, moved into the model's coordinates and mirrored like a reflection. */
function livePoints(): Vec3[] | null {
  const p = tracker.latest?.screen;
  if (!p) return null;
  const aspect = tracker.video.videoWidth / tracker.video.videoHeight || 4 / 3, w = p[0];
  const size = Math.hypot((p[5][0] - p[17][0]) * aspect, p[5][1] - p[17][1]) / 0.66;
  const scale = Math.max(size, Math.hypot((p[9][0] - w[0]) * aspect, p[9][1] - w[1])) || 1;
  return p.map((q): Vec3 => [(-(q[0] - w[0]) * aspect) / scale, -(q[1] - w[1]) / scale, (-(q[2] - w[2]) * aspect) / scale]);
}

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)), real = now - last;
  last = now;
  const playing = mode === 'fight' || mode === 'learn' || mode === 'perk' || mode === 'watch', fresh = tracker.update(now);
  decoder.holdMs = mode === 'perk' ? 750 : 260;
  if (charging) {
    charging.ms += real;
    if (useCamera && (fresh || !tracker.latest)) { // the spell goes once the hand clearly leaves the shape
      const shape = SIGNS.indexOf(typed.at(-1)!), held = (tracker.latest?.probs[shape] ?? 0) > 0.4;
      charging.away = held ? 0 : charging.away + (tracker.latest ? Math.min(100, now - lastCamera) : real);
      lastCamera = now;
    }
    world.setCharge(chargeLevel(), colorOf(typed));
    if (charging.away > 90 || (chargeLevel() >= 1 && (useCamera || charging.ms > 2500))) release();
  } else if (playing && useCamera && !tracker.latest) {
    decoder.update(real, null, validNext());
    if ((unseen += real) > 700 && typed.length && mode === 'fight') clearWord(); // lower your hand to start over
  } else unseen = 0;
  if (playing && !charging && useCamera && tracker.latest) {
    if (fresh) frameGap = Math.min(150, now - lastCamera), (lastCamera = now);
    if (fresh) { const l = decoder.update(frameGap, tracker.latest.probs, validNext(), tracker.latest.moving); if (l) accept(l); }
  }
  if (fresh || (mode !== 'lab' && mode !== 'record')) onFrame?.(dt);

  if (typed.length && !charging && (mode === 'fight' || mode === 'learn') && (idle += dt) > 7) clearWord();
  // Time slows while a word is half spelled, so accuracy beats panic.
  const speed = mode === 'fight' ? (typed.length ? (sim.perks.has('focus') ? 0.3 : 0.5) : 1) : mode === 'paused' ? 0 : 1, gameDt = dt * speed;
  if (mode === 'fight' || mode === 'watch') {
    if (mode === 'fight') playSeconds += dt;
    sim.update(gameDt);
    for (const ev of sim.drain()) {
      world.handle(ev);
      if (ev.type === 'hit') {
        const p = world.project(ev.enemy), color = SPELLS[ev.spell].color;
        if (ev.reaction) { // name a reaction once per cast, then just show the numbers
          const repeat = lastReaction.name === ev.reaction && now - lastReaction.at < 900;
          if (!repeat) { lastReaction = { name: ev.reaction, at: now }; float(ev.reaction, innerWidth / 2, innerHeight * 0.24, color, true); sound.reaction(); }
          float(String(ev.amount), p.x, p.y - 10, color, true);
        }
        else float(ev.note === 'healed' ? `+${ev.amount} healed` : ev.note ? `${ev.amount} blocked` : String(ev.amount), p.x + (Math.random() - 0.5) * 36, p.y, ev.note === 'healed' ? '#8fe08a' : ev.note ? '#a9b9c2' : color);
      } else if (ev.type === 'spawn') { const say = INTRO[ev.enemy.kind]; if (say && mode === 'fight' && !met.has(ev.enemy.kind)) { met.add(ev.enemy.kind); intro = { text: say, until: now + 7000 }; } }
      else if (ev.type === 'arrow') sound.arrow();
      else if (ev.type === 'arrowHit') { if (ev.blocked) { sound.thud(); const p = world.spot(ev.x, 2, ev.z); float('Blocked', p.x, p.y, '#a9b9c2'); } else hurt(); }
      else if (ev.type === 'death') sound.death();
      else if (ev.type === 'breach') hurt();
      else if (ev.type === 'waveClear' && (sim.endless || sim.wave < WAVES.length - 1)) { const w = sim.wave, s = sim; float('Wave cleared', innerWidth / 2, innerHeight * 0.3, '#ffd9a0', true); setTimeout(() => { if ((mode === 'fight' || mode === 'paused') && sim === s && sim.wave === w && !sim.over) advanceTo(w + 1); }, 1500); }
      else if (ev.type === 'over') { const s = sim; setTimeout(() => { if (sim === s && (mode === 'fight' || mode === 'paused')) finish(ev.won); }, 1400); }
    }
    world.setWards(sim.wards);
    if (mode === 'fight') updateHud();
  }
  if (playing) {
    if (useCamera) world.setHand(livePoints(), typed.length ? colorOf(typed) : undefined);
    else {
      if (now - lastLetterAt > 900) poseTarget = REST;
      posed = mixLandmarks(posed, poseTarget, 1 - Math.exp(-dt * 18));
      world.setHand(posed.map(([x, y, z]): Vec3 => [settings.left ? x : -x, y, z]));
    }
  } else if (mode !== 'paused') world.setHand(null);
  world.render(dt, gameDt, mode === 'fight' || mode === 'learn' || mode === 'watch' || mode === 'perk' || mode === 'paused' ? 'play' : 'menu');
}
function hurt() { sound.breach(); const h = $('.hurt', hud); h.classList.remove('on'); void h.offsetWidth; h.classList.add('on'); }
let lastCamera = 0, frameGap = 33, lastReaction = { name: '', at: 0 };
/** If the player paused as the wave ended, wait for them. */
function advanceTo(i: number) { if (mode === 'paused') setTimeout(() => sim.wave === i - 1 && !sim.over && mode !== 'title' && advanceTo(i), 400); else if (mode === 'fight') choosePerk(i); }

title();
void document.fonts.ready.then(() => { if (mode === 'title') drawGuides(screen); });
requestAnimationFrame(frame);
if (import.meta.env.DEV) Object.assign(window, { __game: { get sim() { return sim; }, get mode() { return mode; }, get typed() { return typed; }, get found() { return found; }, get lesson() { return lesson; }, get choices() { return choices; }, tracker, world, skipTo(i: number) { world.clear(); sim.enemies = []; fight(i); } } });
