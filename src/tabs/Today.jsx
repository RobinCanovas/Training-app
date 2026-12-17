import { useState, useRef, useEffect, useMemo } from 'react';
import { Card, Btn, Chip, Icon, Meter, Ring, Segmented, Modal, Field, NumInput, toast, useNow, useArm, cx, fmtK } from '../ui.jsx';
import { A, useAppState, saveFile, useSync } from '../store.js';
import { MEALS, DAY_TYPES, QUICK, QUICK_GROUPS, RESCUE, rampFactor } from '../data/nutrition.js';
import { FOODS, fmtQty } from '../data/foods.js';
import { weekInfo, SESSIONS, RUN_PLAN, START_DATE, WEEKS } from '../data/program.js';
import { todayISO, weekIndex, clampWeek, daysToTarget, fmtShort, fmtLong, dow, toMin, fmtNum, diffDays, addDays } from '../lib/dates.js';
import { measureStatus } from '../lib/body.js';
import { buildIcs } from '../lib/ics.js';
import { weekGoals, streak, nextMilestone } from '../lib/goals.js';
import { latestWeight, targetOnDate, targetsFor, consumedFor, dayTypeFor, scheduleOn, num, parseHealthText, referenceActive, activeFor, weightTrend, mealMacros, mealAt, mealTime, suppOn, estimateMacros, scaleMacros, splitShares, suggestFill } from '../lib/calc.js';

const whenLabel = (date) => (date === todayISO() ? 'aujourd’hui' : `le ${fmtShort(date)}`);

// ───────────── Navigation entre les jours ─────────────
// On peut toujours revenir au moins 7 jours en arrière, même avant le départ : saisir la veille ne doit jamais être bloqué
const maxBackOf = (today) => Math.max(7, diffDays(today, START_DATE));

// Après minuit, la journée « d'hier » n'est souvent pas finie : on propose d'y revenir en un geste
function NightBanner({ back, setBack }) {
  const now = useNow(30000);
  const h = new Date(now).getHours();
  if (back !== 0 || h >= 5) return null;
  return (
    <div className="mb-3 rounded-2xl border border-blue/40 bg-blue/10 px-4 py-3 flex items-center gap-3" role="status">
      <Icon name="Moon" size={20} className="text-blue flex-none" />
      <div className="min-w-0 flex-1 text-[14px] leading-snug">Il est passé minuit. Tu complètes encore la journée d’hier ?</div>
      <Btn size="sm" onClick={() => setBack(1)}>Hier</Btn>
    </div>
  );
}

function DayNav({ date, back, setBack }) {
  const maxBack = maxBackOf(todayISO());
  const btn = 'w-11 h-11 rounded-xl bg-raised border border-line inline-flex items-center justify-center disabled:opacity-35';
  return (
    <div className="mb-3">
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Jour précédent" disabled={back >= maxBack} onClick={() => setBack(back + 1)} className={btn}><Icon name="ChevronLeft" size={20} /></button>
        <div className="min-w-0 flex-1 text-center">
          <div className="text-[16px] font-bold leading-tight truncate">{fmtLong(date)}</div>
          <div className="text-[12.5px] text-muted leading-tight mt-0.5">{back === 0 ? 'Aujourd’hui' : back === 1 ? 'Hier · tu peux compléter cette journée' : 'Journée passée · tu peux la compléter'}</div>
        </div>
        <button type="button" aria-label="Jour suivant" disabled={back <= 0} onClick={() => setBack(back - 1)} className={btn}><Icon name="ChevronRight" size={20} /></button>
      </div>
      {back > 0 && <Btn size="sm" className="w-full mt-2" icon="CalendarCheck" onClick={() => setBack(0)}>Revenir à aujourd’hui</Btn>}
    </div>
  );
}

// ───────────── Jauge de poids 65 → 72 ─────────────
function polar(cx0, cy0, r, deg) { const a = (deg * Math.PI) / 180; return [cx0 + r * Math.cos(a), cy0 - r * Math.sin(a)]; }

function WeightHero({ state, date }) {
  const S = state.settings;
  const { kg, date: lastDate } = latestWeight(state);
  const range = S.targetWeight - S.startWeight;
  const frac = Math.min(1, Math.max(0, (kg - S.startWeight) / range));
  const exp = Math.min(1, Math.max(0, (targetOnDate(S, date) - S.startWeight) / range));
  const W = 240, H = 138, cx0 = 120, cy0 = 120, r = 98;
  const [x0, y0] = polar(cx0, cy0, r, 180);
  const [x1, y1] = polar(cx0, cy0, r, 0);
  const [px, py] = polar(cx0, cy0, r, 180 - 180 * frac);
  const [ex0, ey0] = polar(cx0, cy0, r - 13, 180 - 180 * exp);
  const [ex1, ey1] = polar(cx0, cy0, r + 13, 180 - 180 * exp);
  const week = weekIndex(date);
  const wInfo = weekInfo(clampWeek(week));
  const left = daysToTarget(date);
  const delta = kg - S.startWeight;
  const todayKg = state.weights[date];
  const trend = weightTrend(state, date);
  // Rappel visible tant qu'aucune pesée n'est faite aujourd'hui et que la dernière date de plus de 2 jours (ou n'existe pas)
  const sinceLast = lastDate ? diffDays(date, lastDate) : null;
  const reminder = date !== todayISO() || todayKg != null ? null
    : sinceLast == null ? 'Aucune pesée enregistrée : sans poids, la jauge et la tendance ne bougent pas. Pèse-toi à jeun, avant de manger.'
    : sinceLast >= 3 ? `Dernière pesée il y a ${sinceLast} jours. Pèse-toi à jeun, avant de manger.`
    : null;
  const [draft, setDraft] = useState(todayKg ?? '');
  useEffect(() => { setDraft(todayKg ?? ''); }, [todayKg, date]);
  const save = () => {
    const x = num(draft);
    if (!Number.isFinite(x) || x < 40 || x > 150) { toast('Entre un poids valide, par exemple 65,4', 'warn'); return; }
    A.setWeight(date, Math.round(x * 10) / 10);
    toast(`Pesée enregistrée : ${fmtNum(x)} kg`, 'good');
  };
  return (
    <Card className="overflow-hidden" pad={false}>
      <div className="px-4 pt-4 pb-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="lbl">Poids à jeun</div>
            <div className="text-[13px] text-muted mt-0.5">{lastDate ? `Dernière pesée : ${fmtShort(lastDate)}` : 'Poids de départ, pas encore de pesée'}</div>
          </div>
          <Chip tone="accent" icon="Flag">{left > 0 ? `J−${left}` : left === 0 ? 'Jour J' : `J+${-left}`}</Chip>
        </div>
        <div className="relative mx-auto" style={{ maxWidth: 300 }}>
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full block" role="img" aria-label={`Poids ${fmtNum(kg)} kilos sur un objectif de ${S.targetWeight}`}>
            <path d={`M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`} fill="none" stroke="rgb(var(--line))" strokeWidth="14" strokeLinecap="round" />
            {frac > 0.004 && <path d={`M ${x0} ${y0} A ${r} ${r} 0 0 1 ${px} ${py}`} fill="none" stroke="rgb(var(--accent))" strokeWidth="14" strokeLinecap="round" />}
            <line x1={ex0} y1={ey0} x2={ex1} y2={ey1} stroke="rgb(var(--blue))" strokeWidth="3" strokeLinecap="round" />
            <text x={x0} y={y0 + 16} textAnchor="middle" fontSize="12" fill="rgb(var(--muted))" fontWeight="600">{S.startWeight}</text>
            <text x={x1} y={y1 + 16} textAnchor="middle" fontSize="12" fill="rgb(var(--muted))" fontWeight="600">{S.targetWeight}</text>
          </svg>
          <div className="absolute left-0 right-0 text-center" style={{ top: '40%' }}>
            <div className="text-[52px] leading-none font-bold tracking-tight">{fmtNum(kg)}<span className="text-[18px] text-muted font-semibold ml-1">kg</span></div>
            <div className="text-[13px] text-muted mt-1.5 num">{delta >= 0 ? '+' : '−'}{fmtNum(Math.abs(delta))} kg depuis le départ</div>
          </div>
        </div>
        <div className="flex items-center justify-center gap-4 text-[12px] text-muted mt-1">
          <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-[3px] rounded bg-accent" />Réel</span>
          <span className="inline-flex items-center gap-1.5"><span className="inline-block w-[3px] h-3 rounded bg-blue" />Attendu {date === todayISO() ? 'aujourd’hui' : 'ce jour-là'} : {fmtNum(targetOnDate(S, date))} kg</span>
        </div>
      </div>
      {reminder && (
        <div className="hair px-4 py-2.5 flex items-start gap-2 bg-warn/10" role="status" aria-label="Rappel de pesée">
          <Icon name="Scale" size={16} className="mt-0.5 shrink-0 text-warn" />
          <div className="text-[13px]">{reminder}</div>
        </div>
      )}
      <div className="hair px-4 py-3 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] text-muted">{week < 1 ? 'Départ le lundi 30 novembre' : `Semaine ${clampWeek(week)}/${WEEKS}`}</div>
          <div className="text-[15px] font-semibold truncate">{wInfo.name}</div>
          {trend && <div className="text-[12px] text-muted num mt-0.5" aria-label="Tendance sur 7 jours">Tendance 7 j : <b className="text-text">{fmtNum(trend.avg)} kg</b>{trend.perWeek != null && <span className={trend.perWeek < 0 ? 'text-warn' : trend.perWeek > 0.5 ? 'text-warn' : 'text-good'}> ({trend.perWeek >= 0 ? '+' : '−'}{fmtNum(Math.abs(trend.perWeek), 2)}/sem.)</span>}</div>}
        </div>
        <div className="w-[104px]"><NumInput value={draft} onChange={setDraft} placeholder={fmtNum(kg)} suffix="kg" ariaLabel="Poids du jour à jeun" /></div>
        <Btn variant="primary" onClick={save} aria-label="Enregistrer la pesée">{todayKg != null ? 'Modifier' : 'Peser'}</Btn>
      </div>
    </Card>
  );
}

// ───────────── Séance du jour ─────────────
function TodayPlan({ state, date, go }) {
  const isToday = date === todayISO();
  const sch = scheduleOn(state, date);
  const n = clampWeek(weekIndex(date));
  if (!sch) return null;
  const title = isToday ? 'Au programme aujourd’hui' : `Au programme · ${fmtShort(date)}`;
  if (sch.type === 'gym') {
    const s = SESSIONS[sch.id];
    const done = state.gym[date] && Object.values(state.gym[date].ex || {}).some((l) => l.some((x) => x.done));
    return (
      <Card title={title} icon="Dumbbell" right={state.gym[date]?.finished ? <Chip tone="good" icon="Check">Terminée</Chip> : done ? <Chip tone="good" icon="Check">Commencée</Chip> : <Chip>{s.duration}</Chip>}>
        <div className="text-[12.5px] font-semibold text-muted">Semaine {n} · {weekInfo(n).name} · {sch.where}</div>
        <div className="text-[20px] font-bold leading-tight">{s.name}</div>
        <div className="text-[14px] text-muted mt-0.5">{s.items.length} exercices · {s.focus}</div>
        {isToday
          ? <Btn variant="primary" className="w-full mt-3" icon="Play" onClick={() => go({ tab: 'train', trainSub: 'gym', session: s.id })}>{state.gym[date]?.finished ? 'Voir le résumé' : done ? 'Reprendre le carnet' : 'Ouvrir le carnet'}</Btn>
          : <div className="text-[12.5px] text-muted mt-2 leading-snug">Pour noter cette séance, ouvre l’onglet Sport et choisis la date.</div>}
        {!done && <Btn size="sm" className="w-full mt-2" icon="CalendarX" onClick={() => { A.skipGym(date, true); toast(`Séance retirée ${whenLabel(date)}`, 'good'); }}>Retirer cette séance {isToday ? 'aujourd’hui' : 'ce jour-là'}</Btn>}
      </Card>
    );
  }
  if (sch.type === 'run') {
    const r = RUN_PLAN[n - 1][sch.id];
    const done = state.runs[date];
    return (
      <Card title={title} icon="Footprints" right={done ? <Chip tone="good" icon="Check">Faite</Chip> : <Chip>{String(r.km).replace('.', ',')} km</Chip>}>
        <div className="text-[12.5px] font-semibold text-muted">{r.name} · {sch.where}</div>
        <div className="text-[20px] font-bold leading-tight">{r.title}</div>
        <div className="text-[14px] text-muted mt-1 leading-snug">{r.detail}</div>
        <Btn variant="primary" className="w-full mt-3" icon="Play" onClick={() => go({ tab: 'train', trainSub: 'run' })}>Voir et enregistrer la course</Btn>
      </Card>
    );
  }
  const extraLog = state.gym[date];
  if (extraLog && SESSIONS[extraLog.s]) {
    const xs = SESSIONS[extraLog.s];
    const xdone = Object.values(extraLog.ex || {}).some((l) => l.some((x) => x.done));
    return (
      <Card title={isToday ? 'Séance ajoutée aujourd’hui' : `Séance ajoutée · ${fmtShort(date)}`} icon="Dumbbell" right={extraLog.finished ? <Chip tone="good" icon="Check">Terminée</Chip> : xdone ? <Chip tone="good" icon="Check">Commencée</Chip> : <Chip>{xs.duration}</Chip>}>
        <div className="text-[12.5px] font-semibold text-muted">Hors programme · {sch.type === 'rest' ? 'jour de repos' : 'jour sans salle'}</div>
        <div className="text-[20px] font-bold leading-tight">{xs.name}</div>
        <div className="text-[14px] text-muted mt-0.5">{xs.items.length} exercices · {xs.focus}</div>
        {isToday
          ? <Btn variant="primary" className="w-full mt-3" icon="Play" onClick={() => go({ tab: 'train', trainSub: 'gym', session: xs.id })}>{extraLog.finished ? 'Voir le résumé' : 'Reprendre le carnet'}</Btn>
          : <div className="text-[12.5px] text-muted mt-2 leading-snug">Pour la modifier, ouvre l’onglet Sport et choisis la date.</div>}
      </Card>
    );
  }
  if (sch.skipped) {
    return (
      <Card title={title} icon="BedDouble" right={<Chip tone="warn" icon="CalendarX">Séance retirée</Chip>}>
        <div className="text-[20px] font-bold leading-tight">{SESSIONS[sch.skipped.id].name} : retirée</div>
        <div className="text-[14px] text-muted mt-1 leading-snug">Pas de salle {whenLabel(date)}. La séance n’est pas rattrapée toute seule : pour la faire un autre jour, ouvre l’onglet Sport et choisis la date. Repas, shake et eau comptent comme d’habitude.</div>
        <Btn className="w-full mt-3" icon="Undo2" onClick={() => { A.skipGym(date, false); toast('Séance remise au programme', 'good'); }}>Remettre la séance</Btn>
        {isToday && <Btn className="w-full mt-2" icon="Dumbbell" onClick={() => go({ tab: 'train', trainSub: 'gym' })}>Ajouter une autre séance aujourd’hui</Btn>}
      </Card>
    );
  }
  return (
    <Card title={title} icon="BedDouble">
      <div className="text-[20px] font-bold leading-tight">{sch.label}</div>
      <div className="text-[14px] text-muted mt-1">{sch.hint}</div>
      {isToday && <Btn className="w-full mt-3" icon="Dumbbell" onClick={() => go({ tab: 'train', trainSub: 'gym' })}>Ajouter une séance de salle aujourd’hui</Btn>}
    </Card>
  );
}

function SundayCard({ go, state }) {
  const ms = measureStatus(state.body, todayISO());
  return (
    <Card title="Dimanche : bilan de la semaine" icon="ClipboardList">
      <div className="text-[14px] text-muted leading-snug">Pesée à jeun faite ? Ouvre le bilan : poids moyen, calories, séances, kilomètres, et le conseil du coach pour la semaine qui vient.</div>
      <Btn variant="primary" className="w-full mt-3" icon="ChartLine" onClick={() => go({ tab: 'stats' })}>Ouvrir le bilan de la semaine</Btn>
      {ms.due && (
        <div className="hair mt-3 pt-3">
          <div className="text-[14px] text-muted leading-snug">{ms.last ? `Mensurations : dernière prise il y a ${ms.since} jours. C’est le moment de refaire le tour de taille, de bras, de poitrine et de cuisse.` : 'Mensurations : pas encore de point de départ. Prends-les avant de trop avancer, elles servent de comparaison.'}</div>
          <Btn className="w-full mt-2.5" icon="Ruler" onClick={() => go({ tab: 'health', healthSub: 'body' })}>Prendre mes mesures</Btn>
        </div>
      )}
    </Card>
  );
}

// ───────────── Sync Pacerio ─────────────
function applyRows(rows, date) {
  let n = 0;
  const today = todayISO();
  for (const r of rows) {
    const d = r.date || date;
    if (d > today || diffDays(today, d) > 60) continue;
    A.setPacerio(d, { steps: r.steps ?? undefined, kcal: r.kcal ?? undefined, src: r.date ? 'import' : 'collé', at: Date.now() });
    n++;
  }
  return n;
}

function PacerioCard({ state, date }) {
  const p = state.days[date]?.pacerio;
  const [steps, setSteps] = useState(p?.steps ?? '');
  const [kcal, setKcal] = useState(p?.kcal ?? '');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [text, setText] = useState('');
  const fileRef = useRef(null);
  useEffect(() => { setSteps(p?.steps ?? ''); setKcal(p?.kcal ?? ''); }, [p?.steps, p?.kcal, date]);
  const T = targetsFor(state, date);
  const ref = referenceActive(state, date);
  const sl = T.active?.slope;
  const base = fmtK(T.base);

  // estimation en direct à partir des pas tapés (avant validation)
  const sNum = num(steps), kNum = num(kcal);
  const preview = (() => {
    if (!(sNum > 0) || kNum > 0) return null;
    const tmp = { ...state, days: { ...state.days, [date]: { ...(state.days[date] || {}), pacerio: { steps: Math.round(sNum) } } } };
    const act = activeFor(tmp, date);
    return act ? { act, T: targetsFor(tmp, date) } : null;
  })();

  const save = () => {
    const s = num(steps), k = num(kcal);
    if (!Number.isFinite(s) && !Number.isFinite(k)) { A.clearPacerio(date); toast(`Données Pacerio effacées pour ${whenLabel(date)}`); return; }
    A.setPacerio(date, { steps: Number.isFinite(s) ? Math.round(s) : undefined, kcal: Number.isFinite(k) && k > 0 ? Math.round(k) : undefined, src: 'saisie', at: Date.now() });
    toast(Number.isFinite(k) && k > 0 ? 'Pacerio enregistré' : 'Pas enregistrés : calories actives estimées', 'good');
  };
  const ingest = (txt) => {
    const rows = parseHealthText(txt);
    if (!rows.length) { toast('Rien de lisible. Exemple : « 8450 pas, 620 kcal »', 'warn'); return false; }
    const n = applyRows(rows, date);
    if (!n) { toast('Aucune date récente dans ces données', 'warn'); return false; }
    toast(n === 1 ? `Pacerio importé pour ${whenLabel(date)}` : `${n} jours importés`, 'good');
    return true;
  };
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t && ingest(t)) return;
      if (t) return;
    } catch (e) { /* le presse-papiers est bloqué : zone de collage */ }
    setPasteOpen(true);
  };
  const onFile = (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { ingest(String(rd.result || '')); };
    rd.onerror = () => toast('Lecture du fichier impossible', 'crit');
    rd.readAsText(f);
    e.target.value = '';
  };

  return (
    <Card title="Pas du soir (Pacerio)" icon="Footprints" right={p ? <Chip tone={p.kcal > 0 ? 'good' : 'blue'} icon="Check">{p.kcal > 0 ? (p.src || 'ok') : 'estimé'}</Chip> : <Chip>à saisir</Chip>}>
      <div className="text-[13.5px] text-muted leading-snug mb-3">Entre seulement tes pas : l’appli calcule toute seule tes calories actives et adapte ta cible du jour. Si tu as les vraies calories actives (Pacerio, montre), ajoute-les : elles remplacent l’estimation et la rendent plus juste les jours suivants.</div>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Pas"><NumInput value={steps} onChange={setSteps} placeholder="8 450" ariaLabel="Nombre de pas" /></Field>
        <Field label="Calories actives"><NumInput value={kcal} onChange={setKcal} placeholder={preview ? `auto ≈ ${preview.act.kcal}` : '620'} suffix="kcal" ariaLabel="Calories actives" /></Field>
      </div>
      {preview && (
        <div className="mt-2.5 rounded-xl border border-blue/40 bg-blue/10 px-3 py-2 text-[13.5px] leading-snug" role="status">
          <b>Estimation :</b> ≈ <b className="num">{preview.act.kcal} kcal</b> actives{preview.act.run > 0 ? ` (dont ${preview.act.run} pour la course)` : ''} → cible <b className="num">{fmtK(preview.T.kcal)} kcal</b>. Valide pour l’enregistrer.
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 mt-2.5">
        <Btn variant="primary" onClick={save} icon="Save" size="sm">Valider</Btn>
        <Btn onClick={paste} icon="ClipboardPaste" size="sm">Coller</Btn>
        <Btn onClick={() => fileRef.current && fileRef.current.click()} icon="FileUp" size="sm">Fichier</Btn>
        <input ref={fileRef} type="file" accept=".csv,.json,.txt,text/csv,application/json,text/plain" className="hidden" onChange={onFile} />
      </div>
      <div className="mt-3 rounded-xl bg-raised border border-line px-3 py-2.5 text-[13.5px] leading-snug">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">Cible du jour</span>
          <span className="font-bold num text-[16px]">{fmtK(T.kcal)} kcal</span>
        </div>
        <div className="text-muted mt-0.5">
          {T.src === 'pacerio' && <>Base {base} + <b className="text-text">{T.bonus}</b> ({T.note}).</>}
          {T.src === 'steps' && <>Base {base} + <b className="text-text">{T.bonus}</b> ({T.note}).</>}
          {T.src === 'run' && <>Base {base} + <b className="text-text">{T.bonus}</b> (course du jour : {T.note}).</>}
          {T.src === 'plan' && <>Base {base} + <b className="text-text">{T.bonus}</b> ({T.note}). Remplacé par tes vraies calories dès que tu les saisis.</>}
          {T.src === 'none' && <>Base {base}. Entre tes pas : les calories actives au-dessus de ta journée type ({ref.value} kcal{ref.auto ? ', calculée sur tes derniers jours' : ''}) s’ajoutent automatiquement.</>}
        </div>
        {T.src === 'steps' && sl && (
          <div className="text-muted mt-1.5 text-[12.5px]">
            Calories par pas : <b className="text-text num">{fmtNum(sl.value, 3)}</b> {sl.calibrated ? `(calibrées sur tes ${sl.n} derniers jours avec pas + calories actives).` : '(valeur de départ calculée avec ta taille et ton poids ; elle se calibre dès 3 jours où tu entres pas ET calories actives).'}
          </div>
        )}
      </div>
      <Modal open={pasteOpen} onClose={() => setPasteOpen(false)} title="Coller les données Pacerio">
        <p className="text-[14px] text-muted mb-2.5 leading-snug">Le presse-papiers n’est pas lisible automatiquement ici. Colle le texte copié depuis Pacerio ou ton Raccourci (« Pas : 8 450, Calories actives : 620 »), ou un CSV / JSON.</p>
        <textarea className="inp py-2.5 min-h-[120px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="8450 pas, 620 kcal" aria-label="Données à importer" />
        <div className="grid grid-cols-2 gap-2 mt-3">
          <Btn onClick={() => setPasteOpen(false)}>Annuler</Btn>
          <Btn variant="primary" onClick={() => { if (ingest(text)) { setPasteOpen(false); setText(''); } }}>Importer</Btn>
        </div>
      </Modal>
    </Card>
  );
}

// ───────────── Restants du jour ─────────────
function Remaining({ label, unit, got, target, minimum, strong }) {
  const left = Math.round(target - got);
  const met = got >= target - 0.5;
  const over = !minimum && got > target + (unit === 'kcal' ? 150 : 12);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[14px] font-semibold">{label}</span>
        <span className="text-[13px] text-muted num">
          <b className="text-text text-[15px]">{fmtK(got)}</b> / {minimum ? '≥ ' : ''}{fmtK(target)} {unit}
        </span>
      </div>
      <div className="mt-1.5"><Meter value={got} max={target} done={met && !over} height={strong ? 10 : 8} /></div>
      <div className="mt-1 text-[12.5px] num flex items-center gap-1">
        {over ? <><Icon name="TriangleAlert" size={13} className="text-warn" /><span className="text-warn">{fmtK(got - target)} {unit} au-dessus de la cible</span></>
          : met ? <><Icon name="CircleCheck" size={13} className="text-good" /><span className="text-good">{minimum ? 'Minimum atteint' : 'Objectif atteint'}</span></>
            : <span className="text-muted">Reste {fmtK(left)} {unit}</span>}
      </div>
    </div>
  );
}

function KcalRing({ got, target }) {
  const left = Math.round(target - got);
  const met = got >= target * 0.9;
  const over = got > target + 150;
  return (
    <div className="flex items-center gap-4">
      <Ring value={got} max={target} done={met && !over} over={over} label={`Calories : ${fmtK(got)} sur ${fmtK(target)}`}>
        <span className="num text-[28px] font-bold leading-none">{fmtK(got)}</span>
        <span className="text-[11.5px] text-muted mt-0.5">/ {fmtK(target)} kcal</span>
      </Ring>
      <div className="min-w-0 flex-1">
        <div className="lbl">Calories</div>
        <div className="num text-[15px] mt-1">
          {over ? <span className="text-warn font-semibold">{fmtK(got - target)} kcal au-dessus</span>
            : left <= 0 ? <span className="text-good font-semibold">Objectif atteint</span>
              : <span>Reste {fmtK(left)} kcal</span>}
        </div>
        <div className="text-[12.5px] text-muted mt-1 leading-snug">{met && !over ? 'Zone visée atteinte (≥ 90 %).' : 'Vise au moins 90 % de la cible, c’est elle qui fait grossir.'}</div>
      </div>
    </div>
  );
}

function RemainingCard({ state, date, onQuick }) {
  const T = targetsFor(state, date);
  const C = consumedFor(state, date);
  const extras = state.days[date]?.extras || [];
  const ideas = useMemo(() => suggestFill(T.kcal - C.k, T.p - C.p, QUICK), [T.kcal, T.p, C.k, C.p]);
  return (
    <Card title="Restants du jour" icon="Target" right={<Btn size="sm" icon="Plus" onClick={onQuick}>Ajouter</Btn>}>
      <div className="grid gap-3.5">
        <KcalRing got={C.k} target={T.kcal} />
        <Remaining label="Protéines" unit="g" got={C.p} target={T.p} minimum />
        <Remaining label="Glucides" unit="g" got={C.c} target={T.c} minimum />
        <Remaining label="Lipides" unit="g" got={C.f} target={T.f} />
      </div>
      {ideas.length > 0 && (
        <div className="mt-3 hair pt-2.5">
          <div className="lbl mb-1.5">Idées pour combler</div>
          <div className="grid gap-2">
            {ideas.map((s) => (
              <button key={s.label} type="button" aria-label={`Combler avec ${s.label}`} onClick={() => { A.addExtra(date, s); toast(`Ajouté : ${s.label}`, 'good'); }} className="flex items-center justify-between gap-3 rounded-xl bg-raised border border-line px-3.5 py-2 min-h-[48px] text-left">
                <span className="text-[14px] font-semibold leading-snug min-w-0">{s.label}</span>
                <span className="text-[12.5px] text-muted num flex-none text-right">{s.k} kcal<br />{s.p} g P</span>
              </button>
            ))}
          </div>
          <div className="text-[12px] text-muted mt-1.5 leading-snug">Un repas qui rapproche de ta cible, protéines en priorité. Si un repas du plan n’est pas encore coché, coche-le plutôt.</div>
        </div>
      )}
      {T.ramp > 0 && (
        <div className="mt-3 rounded-xl bg-raised border border-line px-3 py-2 text-[13px] leading-snug text-muted">
          <b className="text-text">Montée progressive :</b> shake à {Math.round(rampFactor(weekIndex(date)) * 100)} % cette semaine, la cible monte toute seule jusqu’à la dose pleine. Aujourd’hui {fmtK(T.kcal)} kcal au lieu de {fmtK(T.kcal + T.ramp)}.
        </div>
      )}
      {extras.length > 0 && (
        <div className="mt-3 hair pt-2.5">
          <div className="lbl mb-1.5">Ajouts du jour</div>
          {extras.map((e, i) => (
            <div key={i} className="flex items-center justify-between gap-2 py-1 text-[14px]">
              <span className="min-w-0">
                <span className="block truncate">{e.label}{e.est && <span className="text-muted text-[12px]"> · macros estimées</span>}</span>
                <span className="block text-[12px] text-muted num">{e.p} g P · {e.c} g G · {e.f} g L</span>
              </span>
              <span className="flex items-center gap-2 text-muted num flex-none">{e.k} kcal
                <button type="button" aria-label={`Retirer ${e.label}`} onClick={() => A.removeExtra(date, i)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-raised"><Icon name="X" size={14} /></button>
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

const normTxt = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').toLowerCase();

/** Derniers ajouts distincts (tous jours confondus), du plus récent au plus ancien. */
function recentExtras(state, max = 6) {
  const seen = new Set();
  const out = [];
  for (const d of Object.keys(state.days).sort().reverse()) {
    const list = state.days[d]?.extras || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (!e || !(e.k > 0) || seen.has(e.label)) continue;
      seen.add(e.label);
      out.push(e);
      if (out.length >= max) return out;
    }
  }
  return out;
}

const MULTS = [{ id: '0.5', label: '½', v: 0.5 }, { id: '1', label: '1', v: 1 }, { id: '1.5', label: '1½', v: 1.5 }, { id: '2', label: '2', v: 2 }, { id: '3', label: '3', v: 3 }];

function QuickAddModal({ open, onClose, date }) {
  const state = useAppState();
  const [search, setSearch] = useState('');
  const [mult, setMult] = useState('1');
  const [label, setLabel] = useState('');
  const [k, setK] = useState('');
  const [p, setP] = useState('');
  const [c, setC] = useState('');
  const [f, setF] = useState('');
  const kk = num(k);
  const est = Number.isFinite(kk) && kk > 0 ? estimateMacros(kk) : null;
  const anyMacro = [p, c, f].some((x) => String(x).trim() !== '');
  const shares = splitShares();
  const add = (e) => { A.addExtra(date, e); toast(`Ajouté : ${e.label}`, 'good'); setSearch(''); setMult('1'); onClose(); };
  const custom = () => {
    if (!Number.isFinite(kk) || kk <= 0 || kk > 6000) { toast('Indique les calories (de 1 à 6 000)', 'warn'); return; }
    const m = anyMacro ? { p: Math.round(num(p) || 0), c: Math.round(num(c) || 0), f: Math.round(num(f) || 0) } : { p: est.p, c: est.c, f: est.f };
    add({ label: label.trim() || 'Repas libre', k: Math.round(kk), ...m, ...(anyMacro ? {} : { est: true }) });
    setLabel(''); setK(''); setP(''); setC(''); setF('');
  };
  const m = MULTS.find((z) => z.id === mult).v;
  const scaled = (q) => (m === 1 ? { label: q.label, ...q.macros } : { label: `${q.label} × ${MULTS.find((z) => z.id === mult).label}`, k: Math.round(q.macros.k * m), p: Math.round(q.macros.p * m), c: Math.round(q.macros.c * m), f: Math.round(q.macros.f * m) });
  const recents = recentExtras(state);
  const needle = normTxt(search.trim());
  const shown = needle ? QUICK.filter((q) => normTxt(q.label).includes(needle)) : QUICK;
  return (
    <Modal open={open} onClose={onClose} title="Ajouter ce que j’ai mangé">
      <div>
        <div className="lbl mb-2">Saisie libre</div>
        <input className="inp mb-2" placeholder="Nom (ex. kebab, barre protéinée)" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Nom de l’ajout" />
        <div className="grid grid-cols-4 gap-2">
          <NumInput value={k} onChange={setK} placeholder="kcal" ariaLabel="Calories" />
          <NumInput value={p} onChange={setP} placeholder={est ? `${est.p} P` : 'P g'} ariaLabel="Protéines" />
          <NumInput value={c} onChange={setC} placeholder={est ? `${est.c} G` : 'G g'} ariaLabel="Glucides" />
          <NumInput value={f} onChange={setF} placeholder={est ? `${est.f} L` : 'L g'} ariaLabel="Lipides" />
        </div>
        <div className="text-[12.5px] text-muted mt-1.5 leading-snug">Seules les calories sont obligatoires. Sans protéines, glucides et lipides, l’appli les estime avec la répartition de ton plan ({shares.p} % P · {shares.c} % G · {shares.f} % L) et le marque « estimé ».</div>
        <Btn variant="primary" className="w-full mt-3" icon="Plus" onClick={custom}>Ajouter à ma journée</Btn>
      </div>
      {recents.length > 0 && !search.trim() && (
        <div className="hair mt-4 pt-4">
          <div className="lbl mb-2">Récents</div>
          <div className="grid gap-2">
            {recents.map((e) => (
              <button key={e.label} type="button" onClick={() => add({ label: e.label, k: e.k, p: e.p, c: e.c, f: e.f, ...(e.est ? { est: true } : {}) })} className="flex items-center justify-between gap-3 rounded-xl bg-raised border border-line px-3.5 min-h-[48px] text-left">
                <span className="font-semibold text-[14.5px] min-w-0 truncate">{e.label}</span>
                <span className="text-[13px] text-muted num flex-none">{e.k} kcal · {e.p} g P</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="hair mt-4 pt-4">
        <div className="lbl mb-2">Raccourcis</div>
        <input className="inp mb-3" type="search" placeholder="Chercher (œuf, riz, chocolat…)" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Chercher un raccourci" />
        <div className="text-[12.5px] font-semibold text-muted mb-1.5">Portions</div>
        <Segmented className="mb-3" options={MULTS.map((z) => ({ id: z.id, label: z.label }))} value={mult} onChange={setMult} compact />
        {search.trim() && shown.length === 0 && (
          <div className="text-[13.5px] text-muted leading-snug">Aucun raccourci pour « {search.trim()} ». Utilise la saisie libre en haut : seules les calories sont obligatoires.</div>
        )}
        {QUICK_GROUPS.map((g) => {
          const rows = shown.filter((q) => q.group === g);
          if (!rows.length) return null;
          return (
            <div key={g} className="mb-3">
              <div className="text-[12.5px] font-semibold text-muted mb-1.5">{g}</div>
              <div className="grid gap-2">
                {rows.map((q) => (
                  <button key={q.id} type="button" onClick={() => add(scaled(q))} className="flex items-center justify-between gap-3 rounded-xl bg-raised border border-line px-3.5 min-h-[48px] text-left">
                    <span className="font-semibold text-[14.5px] min-w-0">{q.label}</span>
                    <span className="text-[13px] text-muted num flex-none">{Math.round(q.macros.k * m)} kcal · {Math.round(q.macros.p * m)} g P</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

// ───────────── Calories réelles d'un repas du plan ─────────────
function MealEditModal({ state, date, id, onClose }) {
  const m = mealAt(state, date, id);
  const cur = state.days[date]?.mealEdits?.[id];
  const base = m.macros;
  const start = cur || base;
  const [k, setK] = useState(String(start.k));
  const [p, setP] = useState(String(start.p));
  const [c, setC] = useState(String(start.c));
  const [f, setF] = useState(String(start.f));
  const [touched, setTouched] = useState(cur && !cur.est ? { p: 1, c: 1, f: 1 } : {});
  const onK = (v) => {
    setK(v);
    const kk = num(v);
    if (Number.isFinite(kk) && kk > 0) {
      const s = scaleMacros(base, kk);
      if (!touched.p) setP(String(s.p));
      if (!touched.c) setC(String(s.c));
      if (!touched.f) setF(String(s.f));
    }
  };
  const save = () => {
    const kk = num(k);
    if (!Number.isFinite(kk) || kk <= 0 || kk > 6000) { toast('Indique les calories du repas (de 1 à 6 000)', 'warn'); return; }
    const out = { k: Math.round(kk), p: Math.round(num(p) || 0), c: Math.round(num(c) || 0), f: Math.round(num(f) || 0) };
    const same = out.k === base.k && out.p === base.p && out.c === base.c && out.f === base.f;
    if (same) { A.clearMealEdit(date, id); A.setMeal(date, id, true); }
    else A.setMealEdit(date, id, { ...out, ...(touched.p && touched.c && touched.f ? {} : { est: true }) });
    toast(`${m.name} : ${fmtK(out.k)} kcal enregistrées`, 'good');
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Calories réelles · ${m.name}`}>
      <p className="text-[14px] text-muted mb-3 leading-snug">Plan : <b className="text-text num">{fmtK(base.k)} kcal</b> · {base.p} g P · {base.c} g G · {base.f} g L. Entre ce que tu as vraiment mangé : le repas est coché et compté avec ces valeurs. Le menu du plan reste intact dans l’onglet Nutrition.</p>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Calories"><NumInput value={k} onChange={onK} suffix="kcal" ariaLabel="Calories du repas" /></Field>
        <Field label="Protéines"><NumInput value={p} onChange={(v) => { setP(v); setTouched((t) => ({ ...t, p: 1 })); }} suffix="g" ariaLabel="Protéines du repas" /></Field>
        <Field label="Glucides"><NumInput value={c} onChange={(v) => { setC(v); setTouched((t) => ({ ...t, c: 1 })); }} suffix="g" ariaLabel="Glucides du repas" /></Field>
        <Field label="Lipides"><NumInput value={f} onChange={(v) => { setF(v); setTouched((t) => ({ ...t, f: 1 })); }} suffix="g" ariaLabel="Lipides du repas" /></Field>
      </div>
      <div className="text-[12.5px] text-muted mt-2 leading-snug">Si tu ne changes que les calories, les protéines, glucides et lipides suivent la proportion du plan (valeurs estimées). Tu peux les corriger à la main.</div>
      <div className={cx('grid gap-2 mt-4', cur ? 'grid-cols-2' : 'grid-cols-1')}>
        {cur && <Btn icon="Undo2" onClick={() => { A.clearMealEdit(date, id); toast('Valeurs du plan remises', 'good'); onClose(); }}>Remettre le plan</Btn>}
        <Btn variant="primary" icon="Save" onClick={save}>Enregistrer</Btn>
      </div>
    </Modal>
  );
}

// ───────────── Checklist anti-oubli ─────────────
function Hydration({ state, date }) {
  const goal = state.settings.water;
  const ml = state.days[date]?.water || 0;
  const segs = Math.round(goal / 250);
  const full = ml >= goal;
  return (
    <div>
      <div className="flex items-baseline justify-between mb-2">
        <div className="flex items-center gap-2 text-[15px] font-semibold"><Icon name="Droplets" size={18} className="text-blue" />Hydratation</div>
        <div className="text-[13px] text-muted num"><b className="text-text text-[15px]">{fmtNum(ml / 1000, 2)}</b> / {fmtNum(goal / 1000, 1)} L {full && <Icon name="CircleCheck" size={14} className="text-good inline -mt-0.5 ml-0.5" />}</div>
      </div>
      <div className="seg-water" style={{ gridTemplateColumns: `repeat(${segs}, 1fr)` }} role="group" aria-label="Jauge d’hydratation, 250 millilitres par segment">
        {Array.from({ length: segs }, (_, i) => (
          <button key={i} type="button" data-on={ml >= (i + 1) * 250 ? '1' : '0'} aria-label={`${(i + 1) * 250} millilitres`}
            onClick={() => A.setWater(date, ml >= (i + 1) * 250 && ml < (i + 2) * 250 ? i * 250 : (i + 1) * 250)} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 mt-2.5">
        <Btn size="sm" onClick={() => A.setWater(date, ml - 250)} icon="Minus">250</Btn>
        <Btn size="sm" onClick={() => A.setWater(date, ml + 250)} icon="Plus">250 ml</Btn>
        <Btn size="sm" variant="primary" onClick={() => A.setWater(date, ml + 500)} icon="Plus">500 ml</Btn>
      </div>
    </div>
  );
}

const hhmmNow = () => { const x = new Date(); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };

function MealRow({ state, date, id, onEdit, minutes }) {
  const [open, setOpen] = useState(false);
  const m = mealAt(state, date, id);
  const eff = mealMacros(state, date, id);
  const d = state.days[date] || {};
  const time = mealTime(state, date, id);
  const edited = !!d.mealEdits?.[id];
  const on = !!d.meals?.[id];
  const late = date === todayISO() && !on ? minutes - toMin(time) : -1;
  return (
    <div className="rounded-xl border border-line bg-raised/60">
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <button type="button" className="check" data-on={on ? '1' : '0'} aria-pressed={on} aria-label={`${m.name} : ${on ? 'fait' : 'à faire'}`} onClick={() => A.toggleMeal(date, id)}>
          {on && <Icon name="Check" size={18} strokeWidth={3} />}
        </button>
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => A.toggleMeal(date, id)}>
          <div className={cx('text-[15.5px] font-semibold leading-tight', on && 'text-muted line-through decoration-1')}>{m.name}</div>
          <div className="text-[13px] text-muted leading-tight mt-0.5 truncate">{m.title}</div>
          <div className="text-[12.5px] text-muted num mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1"><Icon name="Clock" size={12} />{time}</span>
            <span>·</span><span className={cx(edited && 'text-text font-semibold')}>{eff.k} kcal</span><span>·</span><span>{eff.p} g P</span>
            {edited && <Chip tone="blue" className="ml-0.5">modifié</Chip>}
            {late >= 30 && <Chip tone={late >= 90 ? 'serious' : 'warn'} icon="TriangleAlert" className="ml-0.5">En retard {late >= 60 ? `${Math.floor(late / 60)} h ${String(late % 60).padStart(2, '0')}` : `${late} min`}</Chip>}
          </div>
        </button>
        <button type="button" aria-label={`Modifier les calories ${m.name}`} onClick={() => onEdit(id)} className={cx('w-9 h-9 rounded-lg inline-flex items-center justify-center flex-none', edited ? 'text-blue' : 'text-muted')}>
          <Icon name="Pencil" size={16} />
        </button>
        <button type="button" aria-label={`Détails ${m.name}`} aria-expanded={open} onClick={() => setOpen(!open)} className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-muted flex-none">
          <Icon name={open ? 'ChevronUp' : 'ChevronDown'} size={18} />
        </button>
      </div>
      {open && (
        <div className="px-3.5 pb-3 pt-0.5 text-[13.5px]">
          <div className="font-semibold mb-1">{m.title}</div>
          <ul className="text-muted leading-snug">{m.items.map(([fid, q]) => <li key={fid}>{fmtItem(fid, q)}</li>)}</ul>
          <div className="mt-1.5 text-muted leading-snug">{m.how}</div>
          <div className="mt-1.5 text-muted num">Plan : {m.macros.k} kcal · {m.macros.p} g P · {m.macros.c} g G · {m.macros.f} g L</div>
        </div>
      )}
    </div>
  );
}

function SuppRows({ state, date, when }) {
  const d = state.days[date] || {};
  return state.supps.filter((x) => (x.when || 'morning') === when).map((x) => {
    const on = suppOn(d, x.id);
    return (
      <div key={x.id} className="rounded-xl border border-line bg-raised/60 flex items-center gap-3 px-3 py-2.5">
        <button type="button" className="check" data-on={on ? '1' : '0'} aria-pressed={on} aria-label={`${x.name} ${x.dose || ''}`.trim()} onClick={() => A.toggleSupp(date, x.id)}>
          {on && <Icon name="Check" size={18} strokeWidth={3} />}
        </button>
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => A.toggleSupp(date, x.id)}>
          <div className={cx('text-[15.5px] font-semibold leading-tight', on && 'text-muted line-through decoration-1')}>{x.name}{x.dose ? ` · ${x.dose}` : ''}</div>
          <div className="text-[12.5px] text-muted mt-0.5">{when === 'morning' ? 'Avec le petit-déjeuner' : 'Le soir'}</div>
        </button>
        <Icon name="FlaskConical" size={18} className="text-muted mr-2" />
      </div>
    );
  });
}

const SUPP_PRESETS = [
  { id: 'creatine', name: 'Créatine monohydrate', dose: '5 g' },
  { id: 'omega3', name: 'Oméga-3', dose: '1 g EPA + DHA' },
  { id: 'mg', name: 'Magnésium', dose: 'dose de l’étiquette', when: 'evening' },
  { name: 'Vitamine D', dose: 'dose de l’étiquette' },
  { name: 'Zinc', dose: 'dose de l’étiquette', when: 'evening' },
  { name: 'Multivitamines', dose: '1 comprimé' },
];

function SuppManager({ state, open, onClose }) {
  const [name, setName] = useState('');
  const [dose, setDose] = useState('');
  const [when, setWhen] = useState('morning');
  const [armed, setArmed] = useArm();
  const [target, setTarget] = useState(null);
  const has = (id, nm) => state.supps.some((x) => (id && x.id === id) || x.name.toLowerCase() === nm.toLowerCase());
  const add = (x) => {
    const nm = (x.name || '').trim();
    if (!nm) { toast('Donne un nom au complément', 'warn'); return; }
    if (has(x.id, nm)) { toast(`${nm} est déjà dans ta liste`, 'warn'); return; }
    A.addSupp({ ...x, name: nm, dose: (x.dose || '').trim(), when: x.when || 'morning' });
    toast(`${nm} ajouté à ta journée`, 'good');
  };
  return (
    <Modal open={open} onClose={onClose} title="Mes compléments">
      <p className="text-[13.5px] text-muted leading-snug mb-3">Ce que tu prends chaque jour : ils apparaissent dans « Matin » ou « Soir » pour être cochés. La dose est celle de l’étiquette ; l’appli ne remplace pas l’avis d’un médecin ou d’un pharmacien. Les prix se saisissent dans Compta › Prix.</p>
      {state.supps.length === 0 && <div className="text-[14px] text-muted mb-3">Aucun complément suivi pour l’instant.</div>}
      <div className="grid gap-2 mb-4">
        {state.supps.map((x) => (
          <div key={x.id} className="rounded-xl border border-line bg-raised/60 px-3 py-2.5 flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold leading-tight truncate">{x.name}</div>
              <div className="text-[12.5px] text-muted truncate">{x.dose || 'dose non précisée'} · {(x.when || 'morning') === 'morning' ? 'matin' : 'soir'}</div>
            </div>
            <Btn size="sm" icon="Trash2" aria-label={armed && target === x.id ? `Confirmer le retrait de ${x.name}` : `Retirer ${x.name}`} variant={armed && target === x.id ? 'primary' : 'ghost'}
              onClick={() => { if (armed && target === x.id) { A.removeSupp(x.id); setArmed(false); toast(`${x.name} retiré`); } else { setTarget(x.id); setArmed(true); } }}>
              {armed && target === x.id ? 'Confirmer' : 'Retirer'}
            </Btn>
          </div>
        ))}
      </div>
      <div className="lbl mb-2">Ajouter</div>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {SUPP_PRESETS.filter((x) => !has(x.id, x.name)).map((x) => (
          <button key={x.name} type="button" onClick={() => add(x)} className="chip min-h-[36px]"><Icon name="Plus" size={12} />{x.name}</button>
        ))}
      </div>
      <input className="inp mb-2" placeholder="Nom (ex. Whey hors shake)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom du complément" />
      <input className="inp mb-2" placeholder="Dose (ex. 25 g)" value={dose} onChange={(e) => setDose(e.target.value)} aria-label="Dose du complément" />
      <div className="grid grid-cols-2 gap-2 mb-3">
        {[['morning', 'Matin'], ['evening', 'Soir']].map(([k, l]) => (
          <button key={k} type="button" aria-pressed={when === k} onClick={() => setWhen(k)}
            className={cx('min-h-[44px] rounded-xl text-[15px] font-semibold border', when === k ? 'bg-accent text-accent-ink border-accent' : 'bg-raised border-line text-muted')}>{l}</button>
        ))}
      </div>
      <Btn variant="primary" className="w-full" icon="Plus" onClick={() => { add({ name, dose, when }); setName(''); setDose(''); }}>Ajouter ce complément</Btn>
    </Modal>
  );
}

function WakeRow({ state, date }) {
  const w = state.days[date]?.wake || '';
  const isToday = date === todayISO();
  const bk = w ? mealTime(state, date, 'bkf') : null;
  return (
    <div className="mb-2.5">
      <div className="flex items-end gap-2">
        <Field label="Heure de réveil" className="flex-1">
          <input type="time" className="inp" value={w} onChange={(e) => A.setWake(date, e.target.value)} aria-label="Heure de réveil" />
        </Field>
        {isToday && <Btn icon="Sunrise" onClick={() => { A.setWake(date, hhmmNow()); toast('Réveil noté', 'good'); }}>Maintenant</Btn>}
      </div>
      <div className="text-[12.5px] text-muted mt-1.5 leading-snug">{w ? `Petit-déjeuner visé à ${bk}, dans la demi-heure qui suit le réveil.` : 'Note ton heure de réveil : le petit-déjeuner s’en déduit. Rien mangé au réveil ? C’est ça qui fait dérailler la journée.'}</div>
    </div>
  );
}

function Moment({ id, title, icon, done, total, children }) {
  return (
    <div id={`flow-${id}`} style={{ scrollMarginTop: 72 }}>
      <Card title={title} icon={icon} right={<Chip tone={done === total ? 'good' : undefined}>{done}/{total}</Chip>}>
        <div className="grid gap-1.5">{children}</div>
      </Card>
    </div>
  );
}

const sortByTime = (state, date, ids) => ids.slice().sort((a, b) => toMin(mealTime(state, date, a)) - toMin(mealTime(state, date, b)));
const countOn = (d, ids) => ids.filter((id) => d.meals?.[id]).length;

function MorningCard({ state, date, onEdit, onSupps }) {
  const now = useNow(30000);
  const d = state.days[date] || {};
  const x = new Date(now);
  const minutes = x.getHours() * 60 + x.getMinutes();
  const morning = state.supps.filter((s) => (s.when || 'morning') === 'morning');
  const done = (d.wake ? 1 : 0) + countOn(d, ['bkf']) + morning.filter((s) => suppOn(d, s.id)).length;
  const total = 2 + morning.length;
  return (
    <Moment id="morning" title="Matin" icon="Sunrise" done={done} total={total}>
      <WakeRow state={state} date={date} />
      <MealRow state={state} date={date} id="bkf" onEdit={onEdit} minutes={minutes} />
      <SuppRows state={state} date={date} when="morning" />
      <Btn size="sm" icon="FlaskConical" onClick={onSupps}>Mes compléments</Btn>
    </Moment>
  );
}

function MiddayCard({ state, date, onEdit }) {
  const now = useNow(30000);
  const d = state.days[date] || {};
  const x = new Date(now);
  const minutes = x.getHours() * 60 + x.getMinutes();
  return (
    <Moment id="midday" title="Midi" icon="Utensils" done={countOn(d, ['lunch'])} total={1}>
      <MealRow state={state} date={date} id="lunch" onEdit={onEdit} minutes={minutes} />
    </Moment>
  );
}

function EveningCard({ state, date, onEdit, onRescue, onQuick }) {
  const now = useNow(30000);
  const d = state.days[date] || {};
  const x = new Date(now);
  const minutes = x.getHours() * 60 + x.getMinutes();
  const ids = sortByTime(state, date, DAY_TYPES[dayTypeFor(state, date)].meals.filter((id) => id !== 'bkf' && id !== 'lunch'));
  const evening = state.supps.filter((s) => s.when === 'evening');
  const water = (d.water || 0) >= state.settings.water ? 1 : 0;
  const done = countOn(d, ids) + water + evening.filter((s) => suppOn(d, s.id)).length;
  const total = ids.length + 1 + evening.length;
  return (
    <Moment id="evening" title="Après-midi et soir" icon="Moon" done={done} total={total}>
      {ids.map((id) => <MealRow key={id} state={state} date={date} id={id} onEdit={onEdit} minutes={minutes} />)}
      <div className="rounded-xl border border-line bg-raised/60 px-3.5 py-3"><Hydration state={state} date={date} /></div>
      <SuppRows state={state} date={date} when="evening" />
      <div className="grid gap-2 mt-1.5">
        <Btn icon="PencilLine" onClick={onQuick}>Ajouter ce que j’ai mangé</Btn>
        <Btn icon="LifeBuoy" onClick={onRescue}>J’ai oublié un repas</Btn>
      </div>
    </Moment>
  );
}

// ───────────── Fil de la journée : où j'en suis ─────────────
function DayFlow({ state, date }) {
  const d = state.days[date] || {};
  const sch = scheduleOn(state, date);
  const type = dayTypeFor(state, date);
  const evIds = DAY_TYPES[type].meals.filter((id) => id !== 'bkf' && id !== 'lunch');
  const steps = [
    { k: 'morning', label: 'Matin', icon: 'Sunrise', ok: !!d.wake && !!d.meals?.bkf },
    { k: 'midday', label: 'Midi', icon: 'Utensils', ok: !!d.meals?.lunch },
  ];
  if (sch && (sch.type === 'gym' || sch.type === 'run')) {
    const g = state.gym[date];
    steps.push({ k: 'session', label: sch.type === 'gym' ? 'Séance' : 'Course', icon: sch.type === 'gym' ? 'Dumbbell' : 'Footprints',
      ok: sch.type === 'gym' ? !!(g && Object.values(g.ex || {}).some((l) => l.some((x) => x.done))) : !!state.runs[date] });
  }
  steps.push({ k: 'evening', label: 'Soir', icon: 'Moon', ok: evIds.every((id) => d.meals?.[id]) && (d.water || 0) >= state.settings.water });
  steps.push({ k: 'steps', label: 'Pas', icon: 'Footprints', ok: d.pacerio?.steps > 0 || d.pacerio?.kcal > 0 });
  const go = (k) => { const el = document.getElementById(`flow-${k}`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const next = steps.find((x) => !x.ok);
  return (
    <div className="mb-3">
      <div className="flex gap-1.5" role="group" aria-label="Fil de la journée">
        {steps.map((x) => (
          <button key={x.k} type="button" onClick={() => go(x.k)} aria-label={`${x.label} : ${x.ok ? 'fait' : 'à faire'}`}
            className={cx('flex-1 min-w-0 rounded-xl border px-1 py-2 flex flex-col items-center gap-1 text-[11.5px] font-semibold', x.ok ? 'border-good/50 bg-good/10 text-good' : x === next ? 'border-accent/60 bg-accent/10 text-text' : 'border-line bg-raised text-muted')}>
            <Icon name={x.ok ? 'CircleCheck' : x.icon} size={18} />
            <span className="truncate max-w-full">{x.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const fmtItem = (id, q) => `${FOODS[id].n} · ${fmtQty(id, q)}`;

function RescueModal({ open, onClose, date }) {
  const shake = QUICK.find((q) => q.id === 'q-shake');
  return (
    <Modal open={open} onClose={onClose} title="J’ai oublié un repas">
      <p className="text-[14px] text-muted mb-3 leading-snug">Pas de panique : une journée se rattrape. Voici l’ordre à suivre.</p>
      <ol className="grid gap-2.5 mb-4">
        {RESCUE.map((t, i) => (
          <li key={i} className="flex gap-3 items-start">
            <span className="w-6 h-6 flex-none rounded-full bg-accent text-accent-ink text-[13px] font-bold inline-flex items-center justify-center mt-0.5">{i + 1}</span>
            <span className="text-[15px] leading-snug">{t}</span>
          </li>
        ))}
      </ol>
      <Btn variant="primary" className="w-full" icon="GlassWater" onClick={() => { A.addExtra(date, { label: shake.label, ...shake.macros }); toast('Shake ajouté à ta journée', 'good'); onClose(); }}>Ajouter un shake à ma journée</Btn>
    </Modal>
  );
}

// ───────────── Forme du jour ─────────────
// Une page web ne peut pas sonner en arrière-plan : le Calendrier de l'iPhone le fait (notification à chaque repas)
function RemindersCard({ state, date }) {
  const [note, setNote] = useState('');
  if (date !== todayISO() || state.flags?.reminders) return null;
  const exportIcs = async () => {
    const r = await saveFile('cap72-alarmes.ics', buildIcs(state.settings.times));
    if (r.ok) { A.setFlag('reminders', 'exported'); toast('Ouvre le fichier pour l’ajouter à Calendrier', 'good'); }
    else if (r.code === 'declined') toast('Téléchargement annulé');
    else setNote('Le téléchargement n’est pas disponible ici : onglet Nutrition → Alarmes, crée les alarmes à la main dans Horloge.');
  };
  return (
    <Card title="Rappels de repas" icon="BellRing">
      <div className="text-[14px] leading-snug">Tu oublies tes repas : fais-toi notifier. Un fichier ajoute au Calendrier de ton iPhone une notification à chaque repas et au shake, jusqu’au 4 avril.</div>
      <div className="text-[12.5px] text-muted leading-snug mt-1.5">Le fichier se télécharge, puis tu l’ouvres et tu touches « Ajouter tout » dans Calendrier. Il suit les horaires de tes réglages. Une notification respecte le mode silencieux : pour un vrai réveil, garde Horloge.</div>
      <Btn variant="primary" className="w-full mt-3" icon="CalendarPlus" onClick={exportIcs}>Ajouter les rappels au Calendrier</Btn>
      {note && <div className="mt-2 text-[13px] text-warn leading-snug" role="status">{note}</div>}
      <button type="button" onClick={() => A.setFlag('reminders', 'skip')} className="mt-2.5 w-full text-center text-[13px] text-muted underline decoration-dotted underline-offset-2 min-h-[36px]">J’ai déjà mes alarmes, ne plus afficher</button>
    </Card>
  );
}

// Rappel de sauvegarde : seulement si la copie en ligne ne fonctionne pas et que l'export date de plus de 4 jours
function BackupBanner({ state, date }) {
  const sync = useSync();
  if (date !== todayISO() || sync.status === 'ok' || sync.status === 'syncing') return null;
  const hasData = Object.keys(state.weights).length + Object.keys(state.gym).length + Object.keys(state.runs).length > 0;
  const last = state.flags?.lastExport;
  const age = last ? diffDays(date, last) : 99;
  if (!hasData || age <= 4) return null;
  return (
    <div className="mb-3 rounded-2xl border border-warn/50 bg-warn/10 px-4 py-3 flex items-center gap-3" role="status">
      <Icon name="ShieldAlert" size={22} className="text-warn flex-none" />
      <div className="min-w-0 flex-1 text-[13.5px] leading-snug"><b>Tes données ne sont que sur ce téléphone.</b> <span className="text-muted">{last ? `Dernier export il y a ${age} jours.` : 'Aucun export pour le moment.'}</span></div>
      <Btn size="sm" variant="primary" onClick={() => window.dispatchEvent(new Event('cap72:open-data'))}>Sauvegarder</Btn>
    </div>
  );
}

// Le soir : de quoi préparer demain (le matin, tu n'as ni le temps ni l'énergie de réfléchir)
function TomorrowCard({ state, date }) {
  const now = useNow(60000);
  if (date !== todayISO() || new Date(now).getHours() < 19) return null;
  const tm = addDays(date, 1);
  const sch = scheduleOn(state, tm);
  const T = targetsFor(state, tm);
  const d = dow(tm);
  const place = d === 1 || d === 2 ? 'IUT' : d >= 3 && d <= 5 ? 'entreprise' : null;
  const plan = !sch ? 'À définir' : sch.type === 'gym' ? `Muscu · ${SESSIONS[sch.id]?.name || ''}` : sch.type === 'run' ? `Course ${sch.id}` : sch.label;
  const meals = DAY_TYPES[dayTypeFor(state, tm)].meals;
  return (
    <Card title={`Demain · ${fmtLong(tm)}`} icon="CalendarClock">
      <div className="grid gap-1.5 text-[14px] leading-snug">
        <div className="flex justify-between gap-3"><span className="text-muted">Au programme</span><b className="text-right">{plan}{sch?.where ? ` (${sch.where})` : ''}</b></div>
        <div className="flex justify-between gap-3"><span className="text-muted">Petit-déjeuner</span><b>{mealTime(state, tm, 'bkf')}</b></div>
        <div className="flex justify-between gap-3"><span className="text-muted">Cible</span><b className="num">{fmtK(T.kcal)} kcal · {meals.length} repas</b></div>
      </div>
      <div className="mt-3 rounded-xl bg-raised border border-line px-3 py-2 text-[13px] leading-snug text-muted">
        {place ? <><b className="text-text">Journée {place === 'IUT' ? 'à l’IUT' : 'en entreprise'} :</b> mets le déjeuner et le shake dans ton sac ce soir. Un repas oublié coûte plus cher qu’une minute de préparation.</> : <><b className="text-text">Journée à la maison :</b> pas d’excuse pour sauter un repas, et le frigo est à côté.</>}
        {' '}Règle ton heure de réveil demain matin pour que l’heure du petit-déjeuner s’ajuste.
      </div>
    </Card>
  );
}

function GoalsCard({ state, date }) {
  const today = todayISO();
  const G = weekGoals(state, date, today);
  const st = streak(state, today);
  const mile = nextMilestone(today);
  return (
    <Card title={`Objectifs · semaine ${G.n}`} icon="Flag" right={st > 0 ? <span className="chip" style={{ color: 'rgb(var(--accent))' }}><Icon name="Flame" size={13} />{st} jour{st > 1 ? 's' : ''} d’affilée</span> : null}>
      {!G.started && <p className="text-[13.5px] text-muted mb-3 leading-snug">Le compteur démarre lundi 30 novembre. Voici ce que tu viseras chaque semaine.</p>}
      <div className="grid gap-3">
        {G.items.map((it) => {
          const full = it.done >= it.goal;
          return (
            <div key={it.id}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[14px] font-semibold">{it.label}</span>
                <span className="text-[13px] num text-muted"><b className={cx('text-[15px]', full ? 'text-good' : 'text-text')}>{it.done}</b> / {it.goal}</span>
              </div>
              <div className="mt-1.5"><Meter value={it.done} max={it.goal} done={full} height={7} /></div>
              {it.note && G.started && <div className="mt-0.5 text-[12px] text-muted">{it.note}</div>}
            </div>
          );
        })}
      </div>
      {G.todo.length > 0 && G.started && (
        <div className="mt-3 hair pt-2.5 text-[13px] text-muted leading-snug">
          Encore au programme cette semaine : {G.todo.map((s) => (s.type === 'gym' ? `muscu (${s.id})` : `course ${s.id}`)).join(', ')}.
        </div>
      )}
      {mile && <div className="mt-2 text-[13px] text-muted leading-snug"><Icon name="CalendarDays" size={13} className="inline -mt-0.5 mr-1" />Prochain jalon : <b className="text-text">{mile.label}</b>, {mile.when}.</div>}
    </Card>
  );
}

function CheckinCard({ state, date }) {
  const c = state.days[date]?.checkin || {};
  const set = (patch) => A.setCheckin(date, patch);
  const energy = Number(c.energy) || 0;
  return (
    <Card title="Forme du jour" icon="HeartPulse">
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Sommeil (nuit passée)"><NumInput value={c.sleep ?? ''} onChange={(v) => set({ sleep: v })} placeholder="7,5" suffix="h" ariaLabel="Heures de sommeil" /></Field>
        <Field label="Énergie" as="div">
          <div className="grid grid-cols-5 gap-1">
            {[1, 2, 3, 4, 5].map((v) => (
              <button key={v} type="button" aria-pressed={energy === v} aria-label={`Énergie ${v} sur 5`} onClick={() => set({ energy: energy === v ? undefined : v })}
                className={cx('min-h-[44px] rounded-lg text-[15px] font-bold num border', energy === v ? 'bg-accent text-accent-ink border-accent' : 'bg-raised border-line text-muted')}>{v}</button>
            ))}
          </div>
        </Field>
      </div>
      <input className="inp mt-2.5" placeholder="Note : stress, courbatures, appétit…" value={c.note ?? ''} onChange={(e) => set({ note: e.target.value })} aria-label="Note du jour" />
      <div className="text-[12.5px] text-muted mt-2 leading-snug">1 = à plat, 5 = en pleine forme. Sert à repérer les jours où l’appétit ou la forme baissent ; la moyenne apparaît dans le bilan de la semaine.</div>
    </Card>
  );
}

// ───────────── Bandeau d'alerte « repas en retard » ─────────────
// Carte « Maintenant » : la prochaine chose à faire, cochable en un geste. Remplace l'ancienne alerte repas en retard.
function NowCard({ state, date, go }) {
  const now = useNow(30000);
  if (date !== todayISO()) return null;
  const d = state.days[date] || {};
  const type = dayTypeFor(state, date);
  const x = new Date(now);
  const minutes = x.getHours() * 60 + x.getMinutes();
  const sch = scheduleOn(state, date);
  const tasks = DAY_TYPES[type].meals.map((id) => ({ kind: 'meal', id, at: toMin(mealTime(state, date, id)), done: !!d.meals?.[id], target: id === 'bkf' ? 'morning' : id === 'lunch' ? 'midday' : 'evening' }));
  if (sch && (sch.type === 'gym' || sch.type === 'run')) {
    const g = state.gym[date];
    const done = sch.type === 'gym' ? !!(g && (g.finished || Object.values(g.ex || {}).flat().every((z) => z.done) && Object.keys(g.ex || {}).length)) : !!state.runs[date];
    tasks.push({ kind: 'session', id: sch.type, at: 17 * 60 + 30, done, sch, target: 'session' });
  }
  tasks.push({ kind: 'steps', id: 'steps', at: 21 * 60 + 30, done: d.pacerio?.steps > 0 || d.pacerio?.kcal > 0, target: 'steps' });
  const todo = tasks.filter((t) => !t.done).sort((a, b) => a.at - b.at);
  const goto = (k) => { const el = document.getElementById(`flow-${k}`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const hh = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const late = todo.filter((t) => t.kind === 'meal' && minutes - t.at >= 30);

  if (!todo.length) {
    return (
      <div className="mb-3 rounded-2xl border border-good/50 bg-good/10 px-4 py-3 flex items-center gap-3" role="status">
        <Icon name="CircleCheck" size={22} className="text-good flex-none" />
        <div className="text-[14.5px] leading-snug"><b>Journée complète.</b> <span className="text-muted">Repas, séance et pas sont faits. Bois ton verre d’eau et dors tôt : c’est là que le muscle se construit.</span></div>
      </div>
    );
  }
  const t = late[0] || todo[0];
  const isLate = late.length > 0;
  const soon = t.at - minutes <= 60;
  const tone = isLate ? 'border-warn/50 bg-warn/10' : soon ? 'border-accent/50 bg-accent/10' : 'border-line bg-surface';
  let title, sub, icon, action = null;
  if (t.kind === 'meal') {
    const M = MEALS[t.id];
    const meal = mealAt(state, date, t.id);
    icon = isLate ? 'BellRing' : M.icon;
    title = isLate ? (late.length === 1 ? `${M.name} pas coché` : `${late.length} repas pas cochés`) : `${M.name} · ${hh(t.at)}`;
    sub = isLate
      ? `Prévu à ${hh(t.at)}. ${late.length > 1 ? 'Bois le shake maintenant, puis rattrape.' : 'Mange maintenant, même une version courte.'}`
      : `${meal.title || M.title}${soon ? '' : ` · dans ${Math.max(0, Math.round((t.at - minutes) / 6) / 10)} h`}`;
    action = <Btn size="sm" variant="primary" icon="Check" aria-label={`Marquer ${M.name} comme fait`} onClick={() => { A.toggleMeal(date, t.id); toast(`${M.name} coché`, 'good'); }}>Fait</Btn>;
  } else if (t.kind === 'session') {
    icon = t.sch.type === 'gym' ? 'Dumbbell' : 'Footprints';
    title = t.sch.type === 'gym' ? 'Séance de muscu' : 'Sortie de course';
    sub = `${t.sch.where || 'Aujourd’hui'} · mange ton repas d’avant-séance 1 h 30 avant.`;
    action = <Btn size="sm" variant="primary" icon="Play" onClick={() => go(t.sch.type === 'gym' ? { tab: 'train', trainSub: 'gym', session: t.sch.id } : { tab: 'train', trainSub: 'run' })}>Commencer</Btn>;
  } else {
    icon = 'Footprints';
    title = 'Pas du soir';
    sub = 'Ouvre Pacerio, note tes pas et tes calories actives : la cible de demain en dépend.';
  }
  return (
    <div className={cx('mb-3 rounded-2xl border px-4 py-3 flex items-center gap-3', tone)} role="status">
      <Icon name={icon} size={22} className={cx('flex-none', isLate ? 'text-warn' : 'text-accent')} />
      <div className="min-w-0 flex-1">
        <div className="lbl">{isLate ? 'En retard' : soon ? 'Maintenant' : 'Ensuite'}</div>
        <div className="text-[15px] font-bold leading-snug"><b>{title}</b></div>
        <div className="text-[13px] text-muted leading-snug">{sub}</div>
      </div>
      <div className="flex flex-col gap-1.5 flex-none">
        {action}
        <Btn size="sm" variant="ghost" onClick={() => goto(t.target)}>Voir</Btn>
      </div>
    </div>
  );
}

export default function Today({ go }) {
  const state = useAppState();
  const [back, setBack] = useState(0);
  useNow(60000); // repasse sur le bon jour après minuit
  const today = todayISO();
  const date = addDays(today, -Math.min(back, maxBackOf(today)));
  const [quick, setQuick] = useState(false);
  const [rescue, setRescue] = useState(false);
  const [editId, setEditId] = useState(null);
  const [supps, setSupps] = useState(false);
  return (
    <div>
      <NightBanner back={back} setBack={setBack} />
      <DayNav date={date} back={back} setBack={setBack} />
      <NowCard state={state} date={date} go={go} />
      <BackupBanner state={state} date={date} />
      <RemindersCard state={state} date={date} />
      <WeightHero state={state} date={date} />
      <DayFlow state={state} date={date} />
      <RemainingCard state={state} date={date} onQuick={() => setQuick(true)} />
      <MorningCard state={state} date={date} onEdit={setEditId} onSupps={() => setSupps(true)} />
      <MiddayCard state={state} date={date} onEdit={setEditId} />
      <div id="flow-session" style={{ scrollMarginTop: 72 }}><TodayPlan state={state} date={date} go={go} /></div>
      <EveningCard state={state} date={date} onEdit={setEditId} onRescue={() => setRescue(true)} onQuick={() => setQuick(true)} />
      <div id="flow-steps" style={{ scrollMarginTop: 72 }}><PacerioCard state={state} date={date} /></div>
      {date === today && dow(date) === 0 && <SundayCard go={go} state={state} />}
      <TomorrowCard state={state} date={date} />
      <GoalsCard state={state} date={date} />
      <CheckinCard state={state} date={date} />
      <SuppManager state={state} open={supps} onClose={() => setSupps(false)} />
      <QuickAddModal open={quick} onClose={() => setQuick(false)} date={date} />
      <RescueModal open={rescue} onClose={() => setRescue(false)} date={date} />
      {editId && <MealEditModal key={`${date}-${editId}`} state={state} date={date} id={editId} onClose={() => setEditId(null)} />}
    </div>
  );
}
