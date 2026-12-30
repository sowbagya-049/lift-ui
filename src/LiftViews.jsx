import { ORDER, MAX_LIFTS, SEC_PER_FLOOR, floorOf, loadOf, hasRoom, dirOf, liftSettings } from './lift.js';

const ROW = 56; // floor row height + gap, matches styles.css

export const state = (sim, l) => {
  if (!hasRoom(sim, l)) return { key: 'full', text: 'Full' };
  const busy = Math.max(l.riders.length / sim.maxPeople, loadOf(l) / sim.maxKg);
  return busy >= 0.7 ? { key: 'nearly', text: 'Almost full' } : { key: 'ok', text: 'Space free' };
};
const heading = (l) => (l.dir > 0 ? 'Going down' : l.dir < 0 ? 'Going up' : 'Standing by');
const arrow = (d) => (d > 0 ? '▼' : d < 0 ? '▲' : '■');

// Live picture of the building: floors, every lift, and who is waiting.
export function Building({ sim, names, from, selected, onPick, mine }) {
  const many = sim.lifts.length > 3;
  return (
    <div className={'building' + (many ? ' many' : '')}>
      <div className="col floors">
        <div className="head">Floor</div>
        {ORDER.map((f) => {
          const inner = <><b>{f}</b><span>{names[f]}</span>{f === from && <small>YOU</small>}</>;
          const cls = 'cell label' + (f === selected ? ' on' : '') + (f === from ? ' from' : '');
          return onPick
            ? <button key={f} className={cls} aria-pressed={f === selected} aria-label={'Floor ' + f + ', ' + names[f]} onClick={() => onPick(f)}>{inner}</button>
            : <div key={f} className={cls}>{inner}</div>;
        })}
      </div>
      {sim.lifts.map((l) => {
        const s = state(sim, l);
        const y = (l.pos + (l.move / SEC_PER_FLOOR) * l.dir) * ROW;
        return (
          <div key={l.id} className={'col shaftcol' + (l.id === mine ? ' mine' : '')}>
            <div className="head">{l.id}</div>
            <div className="well">
              {ORDER.map((f) => <div key={f} className="cell" />)}
              <div className={'car ' + s.key + (l.dwell ? ' open' : '')} style={{ transform: `translateY(${y}px)` }} role="img"
                aria-label={`Lift ${l.id}, floor ${floorOf(l)}, ${heading(l)}, ${l.riders.length} of ${sim.maxPeople} people`}>
                <span aria-hidden="true">{arrow(l.dir)}</span>
                <b>{s.key === 'full' ? 'FULL' : l.riders.length + '/' + sim.maxPeople}</b>
              </div>
            </div>
          </div>
        );
      })}
      <div className="col waitcol">
        <div className="head">Waiting</div>
        {ORDER.map((f) => {
          const here = sim.waiting.filter((w) => w.from === f);
          const me = here.some((w) => w.me);
          const lifts = [...new Set(here.map((w) => w.lift ?? '…'))].sort().join(' ');
          return (
            <div key={f} className={'cell wait' + (me ? ' me' : '')}>
              {here.length > 0 && <><b>{me ? (here.length > 1 ? 'You +' + (here.length - 1) : 'You') : '👤 ' + here.length}</b><small>→ {lifts}</small></>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Meter({ label, value, max, unit, tone }) {
  return (
    <div className="meter" role="meter" aria-label={label} aria-valuemin="0" aria-valuemax={max} aria-valuenow={value}>
      <div><span>{label}</span><b>{value} of {max}{unit}</b></div>
      <i><em className={tone} style={{ width: Math.min(100, (value / max) * 100) + '%' }} /></i>
    </div>
  );
}

export function LiftCard({ sim, lift, mine }) {
  const s = state(sim, lift);
  return (
    <div className={'card liftcard' + (mine ? ' mine' : '')}>
      <div className="liftname"><b>Lift {lift.id}{mine ? ' (yours)' : ''}</b><span className={'pill ' + s.key}>{s.text}</span></div>
      <div className="muted">Floor {floorOf(lift)} · {lift.dwell ? 'Doors open' : heading(lift)}</div>
      <Meter label="People" value={lift.riders.length} max={sim.maxPeople} unit="" tone={s.key} />
      <Meter label="Weight" value={loadOf(lift)} max={sim.maxKg} unit=" kg" tone={s.key} />
    </div>
  );
}

export function WaitingList({ sim }) {
  const groups = new Map();
  for (const w of sim.waiting) {
    const key = [w.from, dirOf(w), w.lift].join('|');
    const g = groups.get(key) ?? { key, from: w.from, dir: dirOf(w), lift: w.lift, n: 0, me: false };
    g.n++; g.me ||= !!w.me;
    groups.set(key, g);
  }
  const list = [...groups.values()].sort((a, b) => b.me - a.me || ORDER.indexOf(a.from) - ORDER.indexOf(b.from));
  if (!list.length) return <div className="card muted">Nobody is waiting.</div>;
  return (
    <ul className="card queue">
      {list.map((g) => (
        <li key={g.key}>
          <span><b>Floor {g.from}</b> · {g.me ? (g.n > 1 ? `You and ${g.n - 1} more` : 'You') : g.n + (g.n > 1 ? ' people' : ' person')} going {g.dir > 0 ? 'down' : 'up'}</span>
          <b>{g.lift ? 'Lift ' + g.lift : 'All full'}</b>
        </li>
      ))}
    </ul>
  );
}

function Stepper({ label, value, step = 1, min, max, onChange }) {
  return (
    <div className="stepper">
      <span>{label}</span>
      <button type="button" aria-label={'Less: ' + label} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>−</button>
      <output>{value}</output>
      <button type="button" aria-label={'More: ' + label} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>+</button>
    </div>
  );
}

export function LiftSettings({ value, onChange }) {
  const v = liftSettings(value);
  const set = (k) => (n) => onChange({ ...v, [k]: n });
  return (
    <div className="settings">
      <Stepper label="Number of lifts" value={v.lifts} min={1} max={MAX_LIFTS} onChange={set('lifts')} />
      <Stepper label="People limit per lift" value={v.maxPeople} min={1} max={30} onChange={set('maxPeople')} />
      <Stepper label="Weight limit (kg)" value={v.maxKg} step={10} min={150} max={3000} onChange={set('maxKg')} />
    </div>
  );
}
