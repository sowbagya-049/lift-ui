import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { ORDER, HOLD_FOR_YOU, createSim, step, callLift, cancelCall, board as boardLift, fillLift, myLift, secondsLeft, estimate, hasRoom, liftSettings, compare } from './lift.js';
import { Building as BuildingView, LiftCard, LiftSettings, WaitingList } from './LiftViews.jsx';
import { useStored, PLACES, NAMES } from './store.js';

const go = (page) => { location.hash = '/' + page; };
function useRoute() {
  const read = () => location.hash.replace('#/', '') || 'home';
  const [page, set] = useState(read);
  useEffect(() => { const f = () => { set(read()); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return page;
}
const Screen = ({ tone = '', back, right, title, children }) => (
  <main className={'screen ' + tone}>
    {(back || right) && <div className="top">{back ? <a href={'#/' + back}>Back</a> : <span />}{right}</div>}
    {title && <h1>{title}</h1>}
    {children}
  </main>
);
const distance = (a, b) => {
  const r = (d) => d * Math.PI / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
};

export default function App() {
  const [page, arg] = useRoute().split('/');
  const [fire, setFire] = useStored('fire', false);
  const [places, setPlaces] = useStored('places', PLACES);
  const [placeId, setPlaceId] = useStored('place', 1);
  const [names, setNames] = useStored('names', NAMES);
  const [prefs, setPrefs] = useStored('prefs', {});
  const place = places.find((p) => p.id === placeId) ?? places[0];
  const [from, setFrom] = useState('G');
  const [to, setTo] = useState(place.up);
  const [mode, setMode] = useStored('mode', 'robin');
  const [busy, setBusy] = useState(false);
  const config = liftSettings(place);
  const [sim, setSim] = useState(() => createSim(place, { mode }));
  const [arrived, setArrived] = useState(null);
  const inside = useRef(new Set());

  // One tick per second. Lifts are out of use during a fire alarm.
  useEffect(() => {
    if (fire) return;
    const id = setInterval(() => setSim((s) => step({ ...s, mode, busy })), 1000);
    return () => clearInterval(id);
  }, [fire, mode, busy]);

  // A different place, or different lift settings, means a different set of lifts.
  const layout = [place.id, config.lifts, config.maxPeople, config.maxKg].join();
  const built = useRef(layout);
  useEffect(() => {
    if (built.current === layout) return;
    built.current = layout;
    setSim(createSim(place, { mode }));
    setTo(place.up);
  }, [layout]);

  // Arrival alert: works while the app is open.
  useEffect(() => {
    if (!navigator.geolocation || !places.some((p) => p.alert && p.approved && p.lat != null)) return;
    const id = navigator.geolocation.watchPosition(({ coords }) => {
      const me = { lat: coords.latitude, lon: coords.longitude };
      for (const p of places.filter((x) => x.alert && x.approved && x.lat != null)) {
        const near = distance(me, p) < 100;
        if (near && !inside.current.has(p.id)) {
          setArrived(p);
          if (window.Notification?.permission === 'granted') navigator.serviceWorker?.ready.then((s) => s.showNotification("You've reached " + p.name, { body: 'Open Lift App to call the lift', icon: '/icon-192.png' }));
        }
        near ? inside.current.add(p.id) : inside.current.delete(p.id);
      }
    }, () => {}, { enableHighAccuracy: true });
    return () => navigator.geolocation.clearWatch(id);
  }, [places]);

  const say = (text) => { if (prefs.voice && window.speechSynthesis) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(text)); } };
  const me = sim.me;
  const lift = myLift(sim);
  const left = useMemo(() => secondsLeft(sim), [sim]);
  const call = (dest, start = from) => {
    if (fire || dest === start) return;
    setArrived(null);
    if (me?.status !== 'riding') {
      setFrom(start); setTo(dest);
      setSim((s) => callLift({ ...s, mode }, start, dest));
    }
    go('track');
  };
  const board = () => setSim(boardLift);
  const cancel = () => { setSim(cancelCall); go('home'); };
  const fill = (id) => setSim((s) => fillLift(s, id));
  const rush = (id) => setSim((s) => ({ ...s, rush: id }));

  useEffect(() => { if (fire) { setSim(createSim(place, { mode })); setArrived(null); } }, [fire]);

  // Spoken and vibration updates.
  useEffect(() => {
    if (!me) return;
    const skipped = me.skipped.at(-1);
    if (me.status === 'waiting') say((skipped ? 'Lift ' + skipped.lift + ' is full. ' : '') + (lift ? 'Lift ' + lift + ' is coming' : 'All lifts are full. Please wait'));
    if (me.status === 'arrived') say('Lift ' + lift + ' is here');
    if (me.status === 'riding') say('Going to floor ' + me.to);
    if (me.status === 'done') say('You reached floor ' + me.to);
    if (me.status === 'missed') say('The lift left without you');
    if (prefs.buzz && (me.status === 'arrived' || me.status === 'done' || skipped)) navigator.vibrate?.(300);
  }, [me?.status, me?.calledAt, lift]);

  const props = { places, setPlaces, place, setPlaceId, names, setNames, prefs, setPrefs, from, setFrom, to, setTo, call, board, cancel, fill, rush, sim, left, lift, mode, setMode, busy, setBusy, arg, fire, setFire };
  let Page = { home: Home, track: Track, places: Places, add: AddPlace, arrive: Arrive, building: Admin, voice: Voice, sos: Sos, access: Access, compare: Compare, summary: Summary, simple: Simple, qr: Qr, door: Door, fire: Fire }[page] ?? Home;
  if (page === 'home' && prefs.simple) Page = Simple;
  // During a fire alarm only the exit, SOS and admin screens are available.
  if (fire && !['sos', 'building'].includes(page)) Page = Fire;
  return (
    <div className={(prefs.big ? 'big ' : '') + (prefs.contrast ? 'contrast' : '')}>
      {arrived && !fire && (
        <div className="toast" role="alert">
          <b>You've reached {arrived.name}</b><p>Call the lift to floor {arrived.up}?</p>
          <div className="row">
            <button className="btn primary" onClick={() => { setPlaceId(arrived.id); call(arrived.up, 'G'); }}>Call lift</button>
            <button className="btn" onClick={() => setArrived(null)}>Not now</button>
          </div>
        </div>
      )}
      <Page {...props} />
    </div>
  );
}

function Home({ place, names, from, setFrom, to, setTo, call, sim, lift }) {
  const active = sim.me && !['done', 'missed'].includes(sim.me.status);
  return (
    <Screen>
      <div className="top"><div><div className="muted">You are at</div><h1>{place.name}</h1></div><a href="#/access" aria-label="Easy access">Aa</a></div>
      <a href="#/places">{sim.lifts.length} {sim.lifts.length > 1 ? 'lifts' : 'lift'} here · Change</a>
      {active && <a className="card banner" href="#/track"><b>{lift ? 'Your lift: ' + lift : 'Waiting for space'}</b><span>Floor {sim.me.from} → {sim.me.to} · View ›</span></a>}
      <label>I am on floor<select value={from} onChange={(e) => setFrom(e.target.value)}>{ORDER.map((f) => <option key={f}>{f}</option>)}</select></label>
      <div className="muted">Tap the floor you want to go to</div>
      <BuildingView sim={sim} names={names} from={from} selected={to} onPick={setTo} mine={active ? lift : null} />
      <div className="callbar">
        <button className="btn primary" disabled={to === from || sim.me?.status === 'riding'} onClick={() => call(to)}>
          {sim.me?.status === 'riding' ? 'You are in a lift' : to === from ? 'You are already on ' + to : 'Call lift to ' + to + ' · ' + names[to]}
        </button>
      </div>
      <h2>Lifts right now</h2>
      <div className={'cards' + (sim.lifts.length > 2 ? ' two' : '')}>{sim.lifts.map((l) => <LiftCard key={l.id} sim={sim} lift={l} mine={active && l.id === lift} />)}</div>
      <h2>Who is waiting</h2>
      <WaitingList sim={sim} />
      <div className="row"><a className="btn" href="#/voice">Speak</a><a className="btn" href="#/places">My places</a><a className="btn red" href="#/sos">SOS</a></div>
      <a href="#/compare">Stairs or lift?</a>
      <div className="row muted"><a href="#/simple">Simple mode</a><a href="#/qr">QR call</a></div>
      <div className="row muted"><a href="#/arrive">Arrival alert</a><a href="#/building">Building admin</a></div>
    </Screen>
  );
}

function Track({ sim, names, lift, left, board, cancel, rush, call }) {
  const me = sim.me;
  if (!me) return <Screen back="home" title="No lift called"><a className="btn primary" href="#/home">Call a lift</a></Screen>;
  const mine = sim.lifts.find((l) => l.id === lift);
  const person = sim.waiting.find((w) => w.me);
  const skipped = me.status === 'waiting' || me.status === 'arrived' ? me.skipped.at(-1) : null;
  const title = {
    waiting: mine ? 'Lift ' + lift + ' is coming' : 'All lifts are full',
    arrived: 'Lift ' + lift + ' is here',
    riding: 'Going to floor ' + me.to,
    done: 'You reached floor ' + me.to,
    missed: 'The lift left without you'
  }[me.status];
  const why = person?.why === 'shared' ? 'You share it with people already waiting on your floor.' : person?.why === 'quick' ? 'It can reach you the soonest.' : 'Round robin: it was this lift’s turn.';
  return (
    <Screen back="home" right={<a href="#/compare">Stairs or lift?</a>} title={title}>
      {skipped && (
        <div className="card warn" role="alert">
          <b>You can't get into Lift {skipped.lift}</b>
          <p>{skipped.why === 'weight' ? 'It has reached its weight limit.' : 'It has reached its people limit.'} {lift ? 'Lift ' + lift + ' will take you instead.' : 'The next lift with space will take you.'}</p>
        </div>
      )}
      <div className="card eta" role="status">
        {me.status === 'waiting' && <><b>{mine && left != null ? left + 's' : '…'}</b><span>{mine ? 'until it reaches floor ' + me.from + '. ' + why : 'We will send one as soon as there is space.'}</span></>}
        {me.status === 'arrived' && <><b>{Math.max(0, HOLD_FOR_YOU - (sim.t - me.arrivedAt))}s</b><span>Doors are open. Get in before they close.</span></>}
        {me.status === 'riding' && <><b>{left}s</b><span>to reach floor {me.to}, {names[me.to]}</span></>}
        {me.status === 'done' && <><b>✓</b><span>You have arrived.</span></>}
        {me.status === 'missed' && <><b>!</b><span>Please call again.</span></>}
      </div>
      {me.status === 'arrived' && <button className="btn primary" onClick={board}>I'm inside, go to {me.to}</button>}
      {me.status === 'done' && <a className="btn primary" href="#/summary">See trip summary</a>}
      {me.status === 'missed' && <button className="btn primary" onClick={() => call(me.to, me.from)}>Call again</button>}
      {mine && me.status !== 'done' && <LiftCard sim={sim} lift={mine} mine />}
      <BuildingView sim={sim} names={names} from={me.from} selected={me.to} mine={lift} />
      <h2>Who is waiting</h2>
      <WaitingList sim={sim} />
      {me.status === 'waiting' && mine && <button className="btn line" disabled={sim.rush === mine.id} onClick={() => rush(mine.id)}>{sim.rush === mine.id ? 'Demo: it will arrive full' : 'Demo: what if Lift ' + mine.id + ' arrives full?'}</button>}
      {(me.status === 'waiting' || me.status === 'arrived') && <button className="btn" onClick={cancel}>Cancel call</button>}
      <a className="btn line" href="#/home">Back to home</a>
    </Screen>
  );
}

function Places({ places, setPlaces, place, setPlaceId }) {
  return (
    <Screen tone="light" back="home" title="My places">
      {places.map((p) => (
        <div key={p.id} className="card" style={{ borderColor: p.id === place.id ? '#FFB224' : 'transparent' }}>
          <b>{p.name}</b><div className="muted">{p.address}</div>
          <div className="muted">Up {p.up} · Down {p.down} · Car {p.car}</div>
          <div style={{ color: p.approved ? '#067647' : '#93370D' }}>{p.approved ? 'Access approved' : 'Waiting for approval'}</div>
          <LiftSettings value={p} onChange={(v) => setPlaces(places.map((x) => x.id === p.id ? { ...x, ...v } : x))} />
          <button className="btn primary" disabled={!p.approved} onClick={() => { setPlaceId(p.id); go('home'); }}>{p.id === place.id ? 'Show lifts here' : 'Use this place'}</button>
        </div>
      ))}
      <a className="btn line" href="#/add">Add a new place</a>
    </Screen>
  );
}

function AddPlace({ places, setPlaces }) {
  const [p, set] = useState({ name: 'Home', address: '', up: '5', down: 'G', car: 'P1', alert: true, ...liftSettings() });
  const [note, setNote] = useState('');
  const field = (k) => ({ value: p[k], onChange: (e) => set({ ...p, [k]: e.target.value }) });
  const locate = () => {
    setNote('Finding you…');
    if (!navigator.geolocation) return setNote('Location is not supported here');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { set((v) => ({ ...v, lat: coords.latitude, lon: coords.longitude })); setNote('Location saved'); },
      () => setNote('Location not allowed'));
  };
  const save = (e) => {
    e.preventDefault();
    window.Notification?.requestPermission?.();
    setPlaces([...places, { ...p, id: Date.now(), approved: false }]); go('places');
  };
  return (
    <Screen tone="light" back="places" title="Add a place">
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label>Save as<select {...field('name')}><option>Home</option><option>Office</option><option>Other</option></select></label>
        <label>Flat, building and address<input required {...field('address')} /></label>
        <button type="button" className="btn line" onClick={locate}>Use my current location</button>
        <div role="status" className="muted">{note}</div>
        <div className="row">
          <label>Up floor<select {...field('up')}>{['R', '5', '4', '3', '2', '1'].map((f) => <option key={f}>{f}</option>)}</select></label>
          <label>Down floor<select {...field('down')}><option>G</option></select></label>
          <label>Car floor<select {...field('car')}><option>P1</option></select></label>
        </div>
        <LiftSettings value={p} onChange={(v) => set({ ...p, ...v })} />
        <label className="check">Alert me when I arrive<input type="checkbox" checked={p.alert} onChange={(e) => set({ ...p, alert: e.target.checked })} /></label>
        <button className="btn primary">Save and request access</button>
      </form>
    </Screen>
  );
}

function Arrive({ place, call }) {
  return (
    <Screen back="home" title={"You've reached " + place.name}>
      <p>Preview of the arrival alert. The lift moves only after you tap.</p>
      <button className="btn primary" onClick={() => call(place.up, 'G')}>Up to floor {place.up}</button>
      <button className="btn" onClick={() => call(place.down, place.up)}>Down to {place.down}</button>
      <button className="btn" onClick={() => call(place.car, 'G')}>Parking {place.car}</button>
      <a href="#/home">Not now</a>
    </Screen>
  );
}

function Admin({ names, setNames, places, setPlaces, place, fire, setFire, mode, setMode, busy, setBusy, sim, fill }) {
  return (
    <Screen tone="light" back="home" title="Building admin">
      <div className="muted">Demo only: a real app must protect this with a login.</div>
      <button className="btn red" aria-pressed={fire} onClick={() => setFire(!fire)}>{fire ? 'End fire mode' : 'Test fire mode'}</button>
      <h2>How lifts are chosen</h2>
      {[['robin', 'Round robin', 'Lifts take turns. Full lifts are skipped.'], ['quick', 'Quickest', 'The lift that can arrive soonest.']].map(([k, name, sub]) => (
        <label key={k} className="card check"><span>{name}<div className="muted">{sub}</div></span><input type="radio" name="mode" checked={mode === k} onChange={() => setMode(k)} /></label>
      ))}
      <h2>Lifts at {place.name}</h2>
      <div className="card"><LiftSettings value={place} onChange={(v) => setPlaces(places.map((x) => x.id === place.id ? { ...x, ...v } : x))} /></div>
      <h2>Demo controls</h2>
      <label className="card check">Busy hour (many people calling)<input type="checkbox" checked={busy} onChange={(e) => setBusy(e.target.checked)} /></label>
      <div className="row wrap">{sim.lifts.map((l) => <button key={l.id} className="btn" disabled={!hasRoom(sim, l)} onClick={() => fill(l.id)}>Fill Lift {l.id}</button>)}</div>
      <h2>Floor names</h2>
      {ORDER.map((f) => <label key={f}>Floor {f}<input value={names[f]} onChange={(e) => setNames({ ...names, [f]: e.target.value })} /></label>)}
      {places.filter((p) => !p.approved).map((p) => (
        <button key={p.id} className="btn primary" onClick={() => setPlaces(places.map((x) => x.id === p.id ? { ...x, approved: true } : x))}>Approve {p.name}</button>
      ))}
    </Screen>
  );
}

function Voice({ place, names, from, call }) {
  const [heard, setHeard] = useState('');
  const [dest, setDest] = useState(null);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const match = (text) => {
    const s = text.toLowerCase();
    const rules = [[/park|car/, place.car], [/reception|ground/, 'G'], [/house|home|flat/, place.up], [/roof/, 'R'], [/gym/, '3']];
    const hit = rules.find(([re]) => re.test(s));
    if (hit) return hit[1];
    const n = s.match(/\b([1-5])\b/);
    return n ? n[1] : null;
  };
  const hear = (text) => { setHeard(text); setDest(match(text)); };
  const listen = () => {
    const r = new Recognition(); r.lang = 'en-IN';
    r.onresult = (e) => hear(e.results[0][0].transcript);
    r.onerror = () => setHeard('Could not hear you. Try typing below.');
    r.start();
  };
  return (
    <Screen back="home" title="Where do you want to go?">
      {Recognition ? <button className="btn primary" onClick={listen}>Tap and speak</button> : <p>Voice is not supported in this browser. Type instead.</p>}
      <label>Or type<input placeholder="Take me to parking" onChange={(e) => hear(e.target.value)} /></label>
      <div role="status">{heard && <p>"{heard}"</p>}{heard && !dest && <p>I did not understand that floor.</p>}</div>
      {dest && <button className="btn primary" disabled={dest === from} onClick={() => call(dest)}>{dest === from ? 'You are already there' : 'Confirm: ' + names[dest] + ' (' + dest + ')'}</button>}
    </Screen>
  );
}

function Sos() {
  const [msg, setMsg] = useState('');
  const timer = useRef();
  const start = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setMsg('Demo: SOS raised. No real alert was sent.'), 2000); };
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  return (
    <Screen tone="sos" back="home" title="Emergency help">
      <button className="btn" style={{ height: 180 }} onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onKeyDown={(e) => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) start(); }} onKeyUp={stop}>Hold 2 seconds for SOS</button>
      <button className="btn line" onClick={() => setMsg('Demo: security is not connected yet.')}>Talk to security</button>
      <a className="btn line" href="tel:112">Call 112</a>
      <div role="alert">{msg}</div>
      <a href="#/fire">Fire alarm on? See the exit</a>
      <p>Stuck inside? Stay calm and do not force the doors.</p>
    </Screen>
  );
}

function Access({ prefs, setPrefs }) {
  const list = [['simple', 'Simple mode', 'Three big buttons on the home screen'], ['wheel', 'Wheelchair', 'Step-free suggestions only'], ['big', 'Large text', 'Bigger text and buttons'], ['voice', 'Spoken updates', 'Announces lift and floor'], ['buzz', 'Vibration alert', 'On supported phones'], ['contrast', 'High contrast', 'Stronger colours']];
  return (
    <Screen tone="light" back="home" title="Easy access">
      {list.map(([k, name, sub]) => (
        <label key={k} className="card check"><span>{name}<div className="muted">{sub}</div></span><input type="checkbox" checked={!!prefs[k]} onChange={(e) => setPrefs({ ...prefs, [k]: e.target.checked })} /></label>
      ))}
    </Screen>
  );
}

function Compare({ prefs, sim, from }) {
  const [n, setN] = useState(1);
  const wait = Math.min(...sim.lifts.map((l) => estimate(sim, l, from, -1)));
  const { lift, stairs } = compare(n, wait);
  const stairsWin = !prefs.wheel && stairs < lift;
  return (
    <Screen back="home" title="Stairs or lift?">
      <div>How many floors up are you going?</div>
      <div className="row">{[1, 2, 3, 4, 5].map((k) => <button key={k} className={'btn' + (k === n ? ' primary' : '')} aria-pressed={k === n} onClick={() => setN(k)}>{k}</button>)}</div>
      <div className="card"><b>Lift: {lift} sec</b><div className="muted">Includes about {wait} sec waiting right now</div></div>
      {!prefs.wheel && <div className="card"><b>Stairs: {stairs} sec</b><div className="muted">About 20 sec for each floor</div></div>}
      <div className="card" role="status">{prefs.wheel ? 'Step-free route: take the lift' : stairsWin ? 'Stairs are faster by ' + (lift - stairs) + ' sec' : 'Lift is faster by ' + (stairs - lift) + ' sec'}</div>
    </Screen>
  );
}

function Summary({ sim }) {
  const me = sim.me;
  if (me?.status !== 'done') return <Screen back="home" title="No finished trip yet" />;
  const wait = me.boardedAt - me.calledAt, ride = me.doneAt - me.boardedAt;
  const stairs = Math.abs(ORDER.indexOf(me.from) - ORDER.indexOf(me.to)) * 20, saved = stairs - wait - ride;
  return (
    <Screen title={'You reached floor ' + me.to}>
      <div className="card">Lift: {me.lift}<br />Wait: {wait} sec<br />Ride: {ride} sec<br />Total: {wait + ride} sec<br />By stairs: about {stairs} sec</div>
      <p>{saved > 0 ? 'You saved ' + saved + ' seconds' : 'Stairs would have been quicker this time'}</p>
      <div className="grow" />
      <a className="btn primary" href="#/home">Done</a>
    </Screen>
  );
}

function Simple({ place, call, prefs, setPrefs }) {
  return (
    <Screen title="Where to?">
      <button className="huge primary" onClick={() => call(place.up, 'G')}>{place.name} · {place.up}</button>
      <button className="huge" onClick={() => call('G', place.up)}>Ground · G</button>
      <a className="huge red" href="#/sos">Help</a>
      <a href="#/home" onClick={() => setPrefs({ ...prefs, simple: false })}>Full mode</a>
    </Screen>
  );
}

// Printable codes for the lift doors. A phone camera opens the matching floor.
function Qr() {
  const [floor, setFloor] = useState('G');
  const [src, setSrc] = useState('');
  const link = location.origin + location.pathname + '#/door/' + floor;
  useEffect(() => { QRCode.toDataURL(link, { width: 520, margin: 2 }).then(setSrc); }, [link]);
  return (
    <Screen back="home" title="Lift door QR codes">
      <label>Floor<select value={floor} onChange={(e) => setFloor(e.target.value)}>{ORDER.map((f) => <option key={f}>{f}</option>)}</select></label>
      {src && <img src={src} alt={'QR code for floor ' + floor} style={{ width: '100%', borderRadius: 24 }} />}
      <p>Print this and fix it beside the lift on floor {floor}.</p>
      <a href={'#/door/' + floor}>Try this code</a>
    </Screen>
  );
}

function Door({ arg, names, call }) {
  const here = ORDER.includes(arg) ? arg : 'G';
  return (
    <Screen back="home" title={'You are on floor ' + here}>
      <p>Where do you want to go?</p>
      {ORDER.filter((f) => f !== here).map((f) => <button key={f} className="btn" onClick={() => call(f, here)}>{f} · {names[f]}</button>)}
    </Screen>
  );
}

function Fire() {
  return (
    <Screen tone="sos" title="Fire alarm: do not use the lift">
      <div className="card"><b>Take Stair A</b><p>Turn left from the lift door. Go down to G and leave by the main gate.</p></div>
      <div className="card"><b>Cannot use stairs?</b><p>Wait at the refuge area beside Stair A and call for help.</p></div>
      <div className="grow" />
      <a className="btn" href="tel:112">Call 112</a>
      <a href="#/sos">SOS help</a>
      <a href="#/building">Building admin</a>
    </Screen>
  );
}
