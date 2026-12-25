// The studio look: every scene is drawn from the time t alone, so any frame can be made on its own and always comes out the same.
// Rules, read off the reference video: start fast and settle long, overlap moves, the camera never stops, blur at the cut,
// words land when they're said, lines draw on, items pop in order, things slide out rather than vanish.
let P, ICONS, root, S = [], capEl, titleEls = [], bigEl, cardEl;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const out = x => x >= 1 ? 1 : x <= 0 ? 0 : 1 - Math.pow(2, -9 * x);
const back = x => { x = clamp(x); const c = 1.4; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ic = (n, s = 48, extra = '') => {
  if (n && !ICONS[n]) throw Error(`no icon called "${n}". There is: ${Object.keys(ICONS).join(', ')}`);
  return `<svg width=${s} height=${s} viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round ${extra}>${ICONS[n || 'user']}</svg>`;
};
const PERSON = '<circle cx="0" cy="-5" r="5.2"/><path d="M-10 11c0-7 4-10.5 10-10.5S10 4 10 11z"/>';
const at = (x, y, html, k, cls = '') => `<div class="abs ${cls}" data-in="${k}" style="left:${x}px;top:${y}px">${html}</div>`;
const svg = inner => `<svg class=lines width=960 height=820 viewBox="0 0 960 820">${inner}</svg>`;
const line = (d, k, cls = '') => `<path d="${d}" class="ln ${cls}" pathLength=1 data-draw="${k}"/>`;
const ring = (n, r, i, off = -90) => { const a = (off + 360 * i / n) * Math.PI / 180; return [480 + r * Math.cos(a), 410 + r * Math.sin(a)]; };
const need = (d, ...ks) => ks.forEach(k => { if (d[k] == null || d[k] === '' || (Array.isArray(d[k]) && !d[k].length)) throw Error(`needs "${k}"`); });
const max = (a, n) => { if (a.length > n) throw Error(`${a.length} items is too many, use ${n} or fewer`); };
const all = (el, q, f) => el.querySelectorAll(q).forEach(f);
const figure = t => { const m = String(t).match(/^([^\d]*)([\d,.]*\d)(.*)$/); return m ? `data-count="${m[2].replace(/,/g, '')}" data-pre="${esc(m[1])}" data-post="${esc(m[3])}"` : ''; };

// In these the empty frame comes first, so spoken cues land on what goes inside it.
const FRAME_FIRST = ['cluster', 'script', 'graph', 'curve', 'bars', 'orbit', 'calendar', 'audience'];

// Each scene returns its HTML, and a move() for anything that isn't a simple pop or a drawn line.
// data-in / data-draw = the step it arrives on. Steps land on the spoken cues when given, otherwise one after another.
const SCENES = {
  object(d) { // 1. one thing, centre stage: a real screenshot, page or product
    if (!d.file) need(d, 'title');
    const w = [92, 84, 96, 70, 88, 94, 60, 90, 76];
    const thing = d.file ? `<img class=shot src="${d.file}">` : `<div class=paper><h3>${esc(d.title)}</h3>${(d.lines || w.map(() => '')).map((l, i) => l ? `<p>${esc(l)}</p>` : `<i style="width:${w[i % 9]}%"></i>`).join('')}</div>`;
    return { html: at(480, d.label ? 370 : 410, thing, 0, 'glow') + (d.label ? at(480, 782, `<div class=pill>${esc(d.label)}</div>`, 1) : ''), steps: d.label ? 2 : 1 };
  },
  phone(d) { // 2. a phone showing a post, page or app
    need(d, 'file');
    return { html: at(480, d.label ? 372 : 410, `<div class=phone><img src="${d.file}"></div>`, 0, 'glow') + (d.label ? at(480, 786, `<div class=pill>${esc(d.label)}</div>`, 1) : ''), steps: d.label ? 2 : 1 };
  },
  cluster(d) { // 3. a ring of people or examples round one idea
    need(d, 'items', 'label'); max(d.items, 8);
    const n = d.items.length, one = i => i.file ? `<img src="${i.file}">` : i.icon ? ic(i.icon, 64) : `<b>${esc((i.label || '?').slice(0, 2))}</b>`;
    return {
      html: `<div class=spin>${d.items.map((i, k) => at(...ring(n, 300, k), `<div class="ava upright">${one(i)}</div>`, k + 1)).join('')}</div>` + at(480, 410, `<div class=hub>${esc(d.label)}</div>`, 0), steps: n + 1,
      move: (el, t) => { el.querySelector('.spin').style.transform = `rotate(${t * 4}deg)`; all(el, '.upright', u => u.style.transform = `rotate(${-t * 4}deg)`); },
    };
  },
  funnel(d) { // 4a. stages narrowing to one thing
    need(d, 'items'); max(d.items, 5);
    const n = d.items.length, h = Math.min(150, 640 / n), W = i => 820 - (520 * i) / n;
    return {
      html: svg(`<defs><linearGradient id=fg${d.key} x1=0 x2=0 y1=0 y2=1><stop offset=0 stop-color="var(--ac)"/><stop offset=1 stop-color="var(--acd)"/></linearGradient></defs>`)
        + d.items.map((t, i) => { const a = W(i), b = W(i + 1) + 30; return at(480, 90 + i * (h + 14) + h / 2, `<svg width=${a} height=${h} class=red><path d="M0 14Q${a / 2} -12 ${a} 14L${(a + b) / 2} ${h - 8}Q${a / 2} ${h + 10} ${(a - b) / 2} ${h - 8}Z" fill="url(#fg${d.key})" stroke="var(--ach)" stroke-width=2 /></svg><span class=over>${esc(t)}</span>`, i, 'drop'); }).join('')
        + (d.icon ? at(480, 105 + n * (h + 14) + 45, `<div class="tile hot small">${ic(d.icon, 46)}</div>`, n) : ''),
      steps: n + (d.icon ? 1 : 0), snd: 'click',
    };
  },
  list(d) { // 4b. points as rows
    need(d, 'items'); max(d.items, 6);
    const n = d.items.length, h = Math.min(132, 740 / n);
    return { html: d.items.map((t, i) => at(480, 410 - (n - 1) * h / 2 + i * h, `<div class=row style="height:${h - 18}px"><b>${i + 1}</b><span>${esc(t)}</span></div>`, i, 'side')).join(''), steps: n, snd: 'click' };
  },
  script(d) { // 5. a script or page with the parts picked out
    need(d, 'items'); max(d.items, 6);
    const col = ['#E0262D', '#F2D21B', '#B23AD6', '#5BC236', '#3B8BEB', '#F08A24'], gap = 560 / Math.max(4, d.items.length);
    return { html: at(480, 400, `<div class=script><h3>${esc(d.title || 'Script')}</h3></div>`, 0, 'glow') + d.items.map((t, i) => at(480, 215 + i * gap, `<div class=sl><u style="background:${col[i]}"></u><span>${esc(t)}</span><i style="background:${col[i]}" data-grow="${i + 1}"></i></div>`, i + 1)).join(''), steps: d.items.length + 1, snd: 'tick' };
  },
  graph(d) { // 6a. one figure and its line
    need(d, 'value', 'source');
    const pts = d.points || (d.down ? [92, 88, 70, 66, 40, 31, 18] : [12, 20, 30, 34, 62, 68, 92]), hi = Math.max(...pts, 1), X = i => 90 + i * 620 / (pts.length - 1), Y = v => 520 - v / hi * 300;
    const p = pts.map((v, i) => `${i ? 'L' : 'M'}${X(i)} ${Y(v)}`).join(''), c = d.down ? 'var(--ac)' : '#2BD267';
    return { html: at(480, 400, `<div class="panel graph"><small>${esc(d.label || '')}</small><strong ${figure(d.value)}>${esc(d.value)}</strong><svg width=800 height=560 viewBox="0 0 800 560"><path d="M80 200V530H730" stroke="var(--mut)" stroke-width=2 fill=none /><path d="${p}L${X(pts.length - 1)} 528L90 528Z" fill="${c}" fill-opacity=.22 data-in=2 class=fadeonly /><path d="${p}" class="ln thick" pathLength=1 data-draw=1 style="stroke:${c}"/></svg><em>${d.points ? '' : 'Line is illustrative. '}Source: ${esc(d.source)}</em></div>`, 0, 'glow'), steps: 3 };
  },
  curve(d) { // a shape over time with its moments named: attention, trust, a story. Not for real figures, use graph
    need(d, 'items'); max(d.items, 6); if (!d.items.every(i => i.at >= 0 && i.at <= 100)) throw Error('every item needs "at", a height from 0 to 100');
    const n = d.items.length, p = d.items.map((i, k) => [130 + 720 * k / Math.max(1, n - 1), 610 - 4.6 * i.at]);
    const path = p.map(([x, y], k) => { if (!k) return `M${x} ${y}`; const [a, b] = p[k - 1], m = (a + x) / 2; return `C${m} ${b} ${m} ${y} ${x} ${y}`; }).join('');
    return {
      html: svg(line('M90 100V640H890', 0, 'pale') + `<path d="${path}" class="ln red" pathLength=1 data-trace />`) + p.map(([x, y], k) => at(x, y, '<div class=dot></div>', k + 1) + at(x, y - 58, `<div class=chip>${esc(d.items[k].label)}</div>`, k + 1)).join('') + (d.label ? at(480, 700, `<div class=lab2>${esc(d.label)}</div>`, 0) : ''), steps: n + 1,
      move: (el, t, dur, cue) => { let k = 0; for (let i = 1; i < n; i++) k += out((t - cue(i + 1) + .25) / .7) / (n - 1); el.querySelector('[data-trace]').style.strokeDashoffset = 1 - k; },
    };
  },
  bars(d) { // 6b. a comparison
    need(d, 'items', 'source'); max(d.items, 5);
    const hi = Math.max(...d.items.map(i => +i.value)), n = d.items.length, w = Math.min(130, 700 / n - 40);
    if (!(hi > 0)) throw Error('every item needs a "value" that is a number');
    return {
      html: svg(line('M110 60V640H860', 0, 'pale')) + d.items.map((i, k) => { const x = 110 + 750 * (k + .5) / n, h = 460 * i.value / hi; return `<div class="bar ${i.hot ? 'hotbar' : ''}" data-h="${h}" data-bar="${k + 1}" style="left:${x - w / 2}px;width:${w}px"></div>` + at(x, 640 - h - 44, `<b class=num>${esc(i.show ?? i.value)}</b>`, k + 1) + at(x, 690, `<div class=lab2>${esc(i.label)}</div>`, k + 1); }).join('') + `<em class=src>Source: ${esc(d.source)}</em>`,
      steps: n + 1, snd: 'click',
    };
  },
  profile(d) { // 7. a real profile, as it looks in the app
    need(d, 'name', 'source');
    return { html: at(480, 380, `<div class="panel prof"><div class="ava big">${d.file ? `<img src="${d.file}">` : `<b>${esc(d.name[0])}</b>`}</div><h3>${esc(d.name)}</h3><p>${esc(d.handle || '')}</p><div class=stats>${(d.stats || []).slice(0, 3).map(s => `<div><b>${esc(s.n)}</b><span>${esc(s.label)}</span></div>`).join('')}</div></div>`, 0, 'glow') + (d.label ? at(480, 760, `<div class=pill>${esc(d.label)}</div>`, 1) : ''), steps: d.label ? 2 : 1 };
  },
  prompt(d) { // 8. typing into an AI chat or a search box
    need(d, 'text'); const n = d.text.length;
    return {
      html: at(480, 390, `<div class="panel prompt"><small>${ic(d.icon || 'spark', 34)} ${esc(d.app || 'Ask anything')}</small><p data-type></p><div class=sendb>${ic('trend', 34)}</div></div>`, 0, 'glow'), steps: 1, snd: 'tick',
      move: (el, t, dur) => { const k = clamp((t - .35) / Math.min(dur * .65, n / 22)), c = Math.round(k * n); el.querySelector('[data-type]').innerHTML = esc(d.text.slice(0, c)) + `<b class=cur style="opacity:${k < 1 || t % 1 < .5 ? 1 : 0}"></b><span style="opacity:0">${esc(d.text.slice(c))}</span>`; },
    };
  },
  pipeline(d) { // 9. what happens next, step by step
    need(d, 'items'); max(d.items, 5);
    const n = d.items.length, g = 760 / n, y = i => 410 + (i - (n - 1) / 2) * g;
    return {
      html: svg(d.items.slice(1).map((_, i) => line(`M480 ${y(i) + 58}V${y(i + 1) - 58}`, i + 1)).join('')) + d.items.map((i, k) => at(480, y(k), i.button ? `<div class=btn>${esc(i.label)}</div>` : `<div class=node><div class="tile ${i.hot ? 'hot' : ''}">${i.file ? `<img src="${i.file}">` : ic(i.icon || 'doc', 56)}</div><span>${esc(i.label || '')}</span></div>`, k)).join(''), steps: n,
    };
  },
  select(d) { // 10. options, and the one that matters
    need(d, 'items', 'pick'); max(d.items, 5);
    if (!d.items.includes(d.pick)) throw Error('"pick" must be one of the items');
    const n = d.items.length, h = Math.min(140, 740 / n);
    return {
      html: d.items.map((t, i) => at(480, 410 + (i - (n - 1) / 2) * h, `<div class=opt style="height:${h - 24}px" ${t === d.pick ? 'data-pick' : 'data-other'}><div>${esc(t)}</div><span>${ic('check', 44)}</span></div>`, i)).join(''), steps: n + 1, snd: 'tick',
      move: (el, t, dur, cue) => { const k = out((t - cue(n)) / .5); all(el, '[data-pick]', e => e.style.setProperty('--g', k)); all(el, '[data-other]', e => { e.style.opacity = 1 - .65 * k; }); },
    };
  },
  audience(d) { // 11. a crowd round one person. keep = pick out the few who matter. question = ask it over the crowd
    const dots = [], keep = i => (i * 7919) % 100 < 14, q = d.question;
    for (let r = 0; r < 7; r++) { const n = 14 + r * 6; for (let i = 0; i < n; i++) { const a = i / n * 6.283 + r * .13, R = 150 + r * 40; dots.push([480 + R * Math.cos(a), 410 + R * Math.sin(a), r]); } }
    return {
      html: svg(`<g class=crowd>${dots.map(([x, y, r], i) => `<g transform="translate(${x} ${y})" data-r=${r} data-i=${i}><g class="p ${d.keep && keep(i) ? 'kept' : ''}">${PERSON}</g></g>`).join('')}</g>`)
        + at(480, 410, q ? `<div class=ask>${esc(q)}</div>` : `<div class="ava mid hot">${ic(d.icon || 'user', 74)}</div>${d.label ? `<div class=tag>${esc(d.label)}</div>` : ''}`, q ? 1 : 0), steps: d.keep ? 3 : 2,
      move: (el, t, dur, cue) => {
        const c = q ? 0 : .12, g = d.keep ? out((t - cue(2)) / .7) : 0; el.querySelector('.crowd').setAttribute('transform', `rotate(${t * 2.2} 480 410)`);
        all(el, '[data-i]', e => { const k = out((t - c - e.dataset.r * .06) / .5), p = e.firstChild, on = p.classList.contains('kept'); p.setAttribute('transform', `rotate(${-t * 2.2}) scale(${(1.02 * k * (on ? 1 + .5 * g : 1)).toFixed(3)})`); e.style.opacity = k * (q ? .3 : 1) * (on ? 1 : 1 - .8 * g); if (on) p.style.fill = g > .02 ? '#2BD267' : ''; });
      },
    };
  },
  mind(d) { // 12. an idea in somebody's head, with people drawn to it
    return {
      html: at(480, 350, `<div class=brain>${ic(d.icon || 'brain', 330, 'style="stroke-width:1.1"')}</div>`, 0, 'glow') + at(480, 620, `<div class=biglab>${esc(d.label || '')}</div>`, 1) + svg([0, 1, 2, 3, 4, 5].map(i => `<g data-pull=${i} class=pull>${PERSON}</g>`).join('')), steps: 2,
      move: (el, t) => all(el, '[data-pull]', e => { const i = +e.dataset.pull, k = (t * .45 + i / 6) % 1, a = i * 1.05 + .5, R = 440 * (1 - k * k) + 60; e.setAttribute('transform', `translate(${480 + R * Math.cos(a)} ${350 + R * .8 * Math.sin(a)}) scale(${2.1 * (1 - k * .5)})`); e.style.opacity = d.still ? 0 : clamp(k * 5) * clamp((1 - k) * 4) * clamp(t * 4); }),
    };
  },
  orbit(d) { // 13. everything connected to one centre
    need(d, 'items', 'label'); max(d.items, 6); const n = d.items.length;
    return {
      html: svg(`<circle cx=480 cy=410 r=290 class=dash /><circle cx=480 cy=410 r=170 class=dash />${d.items.map((_, i) => `${line(`M${ring(n, 110, i).join(' ')}L${ring(n, 182, i).join(' ')}`, i + 1)}`).join('')}`) + at(480, 410, `<div class="ava mid hot">${ic(d.icon || 'user', 74)}</div><div class=tag>${esc(d.label)}</div>`, 0)
        + d.items.map((i, k) => at(...ring(n, 290, k), `<div class="tile small">${i.file ? `<img src="${i.file}">` : ic(i.icon || 'user', 54)}</div>${i.label ? `<div class=lab>${esc(i.label)}</div>` : ''}`, k + 1)).join(''), steps: n + 1,
      move: (el, t) => all(el, '.dash', (c, i) => c.setAttribute('stroke-dashoffset', (i ? -1 : 1) * t * 24)),
    };
  },
  roadmap(d) { // 14. stages joined by a line
    need(d, 'items'); max(d.items, 6);
    const n = d.items.length, p = d.items.map((_, i) => [i % 2 ? 560 : 400, 60 + i * 700 / Math.max(1, n - 1)]);
    return {
      html: svg(p.slice(1).map(([x, y], i) => { const [a, b] = p[i]; return line(`M${a} ${b}C${a} ${(b + y) / 2} ${x} ${(b + y) / 2} ${x} ${y}`, i + 1, 'red'); }).join(''))
        + d.items.map((t, i) => at(...p[i], '<div class=dot></div>', i) + at(p[i][0] + (i % 2 ? 205 : -205), p[i][1], `<div class=road>${esc(t)}</div>`, i)).join(''), steps: n,
    };
  },
  calendar(d) { // 15. how often, or how long
    need(d, 'days');
    return {
      html: at(480, 410, `<div class="panel cal"><h3>${esc(d.label || 'This month')}</h3><div class=days>${Array.from({ length: 28 }, (_, i) => `<span data-day="${d.days.indexOf(i + 1)}">${i + 1}</span>`).join('')}</div></div>`, 0, 'glow'), steps: 2, snd: 'tick',
      move: (el, t, dur, cue) => all(el, '[data-day]', e => { const i = +e.dataset.day; if (i < 0) return; const k = back((t - cue(1) - i * Math.min(.12, dur * .5 / d.days.length)) / .35); e.style.background = `color-mix(in srgb,var(--ac) ${clamp(k) * 100}%,var(--row))`; e.style.color = k > .4 ? '#fff' : ''; e.style.transform = `scale(${.9 + .1 * k})`; }),
    };
  },
  target(d) { // 16. a picture that stands for the idea: hitting the middle, or missing it
    const tip = d.miss ? [760, 170] : [480, 400];
    return {
      html: svg([300, 225, 150, 75].map((r, i) => `<circle cx=480 cy=400 r=${r} data-ringin=${i} fill="${i % 2 ? 'var(--row)' : 'var(--ac)'}" fill-opacity="${i % 2 ? 1 : .4 + i * .3}" stroke="var(--ach)" stroke-width=2 />`).join('') + `<g data-dart><path d="M${tip.join(' ')}l120 -150" class="ln thick on"/><circle cx=${tip[0]} cy=${tip[1]} r=14 fill="var(--fg)"/></g>`) + at(480, 780, `<div class=biglab>${esc(d.label || '')}</div>`, 1), steps: 2, snd: 'click',
      move: (el, t, dur, cue) => { all(el, '[data-ringin]', (e, i) => { e.style.transformOrigin = '480px 400px'; e.style.transform = `scale(${back((t - i * .08) / .45)})`; }); const k = out((t - cue(1)) / .3), g = el.querySelector('[data-dart]'); g.setAttribute('transform', `translate(${(1 - k) * 320} ${-(1 - k) * 400})`); g.style.opacity = k > 0 ? 1 : 0; },
    };
  },
  cta(d) { // 17. comment a word, get a thing
    need(d, 'say', 'get');
    return {
      html: svg(line('M480 270V430', 1)) + at(480, 200, `<div class="panel com"><div class="ava sm">${ic('user', 44)}</div><p data-type></p></div>`, 0) + at(480, 570, d.file ? `<img class="shot s" src="${d.file}">` : `<div class="panel get">${ic(d.icon || 'gift', 70)}<span>${esc(d.get)}</span></div>`, 2, 'glow'), steps: 3, snd: 'tick',
      move: (el, t) => { el.querySelector('[data-type]').textContent = d.say.slice(0, Math.round(clamp((t - .3) / .5) * d.say.length)); },
    };
  },
  exchange(d) { // two sides swapping one thing for another
    need(d, 'left', 'right', 'give', 'get');
    return {
      html: svg(line('M230 300V190H730V300', 2) + line('M730 530V650H230V530', 3)) + at(230, 410, `<div class="ava mid hot">${ic(d.leftIcon || 'user', 74)}</div><div class=lab>${esc(d.left)}</div>`, 0) + at(730, 410, `<div class="ava mid">${ic(d.rightIcon || 'user', 74)}</div><div class=lab>${esc(d.right)}</div>`, 1) + `<div class="abs mover" data-mv><div class=pill>${esc(d.give)}</div></div><div class="abs mover" data-mv><div class="pill green">${esc(d.get)}</div></div>`, steps: 4,
      move: (el, t, dur, cue) => all(el, '[data-mv]', (e, i) => { const k0 = clamp((t - cue(i + 2) - .15) / 1.1), x = 330 + 300 * k0 * k0 * (3 - 2 * k0); e.style.left = (i ? 960 - x : x) + 'px'; e.style.top = (i ? 650 : 190) + 'px'; e.style.opacity = clamp((t - cue(i + 2)) / .2); }),
    };
  },
  compare(d) { // this against that
    need(d, 'left', 'right');
    const col = (s, x, hot, k) => at(x, 410, `<div class="panel col ${hot ? 'hotb' : ''}"><h3>${esc(s.title)}</h3>${s.items.slice(0, 5).map(t => `<p>${ic(hot ? 'check' : 'x', 36)}<span>${esc(t)}</span></p>`).join('')}</div>`, k);
    return { html: col(d.left, 245, false, 0) + col(d.right, 715, true, 1), steps: 2 };
  },
  number(d) { // one figure, big
    need(d, 'text');
    return { html: at(480, 370, `<div class=huge ${figure(d.text)}>${esc(d.text)}</div>`, 0, 'glow') + (d.label ? at(480, 580, `<div class=biglab>${esc(d.label)}</div>`, 1) : ''), steps: d.label ? 2 : 1, snd: 'tick' };
  },
  quote(d) { // somebody's exact words
    need(d, 'text'); const w = d.text.split(' ');
    return {
      html: at(480, 370, `<div class=quote>${w.map((x, i) => `<span data-w=${i}>${esc(x)} </span>`).join('')}</div>`, 0) + (d.label ? at(480, 740, `<div class=pill>${esc(d.label)}</div>`, 1) : ''), steps: d.label ? 2 : 1,
      move: (el, t, dur) => all(el, '[data-w]', (e, i) => { e.style.opacity = .12 + .88 * out((t - .1 - i * Math.min(.13, dur * .55 / w.length)) / .4); }),
    };
  },
};

function title(text) { // *underlined*, [red box], _italic_, | starts a new line, #01 makes it a section chip
  const chip = text.match(/^#(\S+)\s+(.+)$/); if (chip) return `<div class=sect><b>${esc(chip[1])}</b><span>${esc(chip[2])}</span></div>`;
  return text.split('|').map(l => '<div class=tl>' + esc(l.trim()).replace(/\*(.+?)\*/g, '<span class=ul>$1<i></i></span>').replace(/\[(.+?)\]/g, '<span class=bx>$1</span>').replace(/_(.+?)_/g, '<em>$1</em>') + '</div>').join('');
}
function words(el) { // each word on its own, so a title writes itself on
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const n of nodes) { const f = document.createDocumentFragment(); n.textContent.split(/(\s+)/).forEach(w => { if (!w.trim()) f.append(w); else { const s = document.createElement('span'); s.className = 'w'; s.textContent = w; f.append(s); } }); n.replaceWith(f); }
}
function shrink(el, w, low = .5) { // smaller type until it fits; false when it would get too small to read
  for (let k = 1; k >= low; k -= .04) { el.style.zoom = k; if (el.getBoundingClientRect().width <= w + 1) return true; }
  return false;
}

window.setup = async (plan, icons) => {
  P = plan; ICONS = icons; root = document.getElementById('root'); capEl = document.getElementById('cap'); bigEl = document.getElementById('big'); cardEl = document.getElementById('card');
  document.body.style.setProperty('--ac', P.accent); document.body.style.setProperty('--ac2', P.accent2); const bad = [];
  await Promise.all(['700 40px Inter', '800 40px Inter', 'italic 40px "Instrument Serif"'].map(f => document.fonts.load(f)));
  const c = P.card, hole = `M0 0H1080V1920H0ZM${c.x} 1930V${c.y + c.r}Q${c.x} ${c.y} ${c.x + c.r} ${c.y}H${c.x + c.w - c.r}Q${c.x + c.w} ${c.y} ${c.x + c.w} ${c.y + c.r}V1930Z`;
  for (const s of P.scenes) {
    const el = document.createElement('section'); el.className = s.theme === 'light' ? 'light' : 'dark'; let r;
    try { if (!SCENES[s.type]) throw Error(`no scene called "${s.type}". There is: ${Object.keys(SCENES).join(', ')}`); r = SCENES[s.type]({ ...s.data, key: s.n }); } catch (e) { bad.push(`graphic ${s.n} (${s.type}): ${e.message}`); continue; }
    el.innerHTML = `<div class=bg></div><div class=win><div class=stage>${r.html}</div><div class=pulse></div></div>`; root.append(el);
    const b = s.data.box, box = b && !s.data.picture ? `M${b[0]} ${b[1]}H${b[0] + b[2]}V${b[1] + b[3]}H${b[0]}Z` : '';
    el.querySelector('.bg').style.clipPath = `path(evenodd,"${hole}${box}")`; el.querySelector('.win').style.clipPath = `path(evenodd,"${hole}")`;
    const d = s.windows[0][1] - s.a, span = Math.min(d * .6, r.steps * .32), given = s.cues || [], C = FRAME_FIRST.includes(s.type) && given.length && given.length < r.steps ? [s.a, ...given] : given, last = C.length - 1;
    const cue = k => last < 0 || r.points ? .05 + span * k / Math.max(1, r.steps - 1) : k <= last ? C[k] - s.a : C[last] - s.a + .3 * (k - last);
    for (const a of s.acts) for (const i of [].concat(a.on ?? [])) if (r.items && !(i >= 0 && i < r.items)) bad.push(`graphic ${s.n} (${s.type}): "${a.do}" points at ${i + 1}, but there are ${r.items}`);
    S.push({ ...s, el, r, cue, d, given: given.map(x => x - s.a), stage: el.querySelector('.stage'), pulse: el.querySelector('.pulse'), ins: [...el.querySelectorAll('[data-in]')], draws: [...el.querySelectorAll('[data-draw]')], bars: [...el.querySelectorAll('[data-bar]')], grows: [...el.querySelectorAll('[data-grow]')], counts: [...el.querySelectorAll('[data-count]')] });
  }
  if (bad.length) throw Error(bad.join('\n'));
  for (const t of P.titles) { const e = document.createElement('div'); e.className = 'title ' + (t.theme === 'light' ? 'light' : 'dark'); e.innerHTML = title(t.text); words(e); e.style.display = 'block'; document.body.append(e); if (e.querySelectorAll('.tl').length === 1) e.classList.add('one'); if (!shrink(e, 960, .62)) bad.push(`title too long, shorten it or add a | to split it: ${t.text}`); { const r = e.getBoundingClientRect(); t.mid = (r.top + r.bottom) / 2; } titleEls.push({ ...t, e, w: [...e.querySelectorAll('.w')], bar: [...e.querySelectorAll('.ul i,.bx')] }); }
  await Promise.all([...document.images].map(i => i.decode().catch(() => bad.push('this picture could not be opened: ' + decodeURI(i.src.split('/').pop())))));
  for (const s of S) { // nothing may run off its space, or be too small to read
    s.el.style.display = 'block';
    all(s.stage, '.over,.row span,.opt div,.hub,.huge,.biglab,.tcard,.stepc span', e => { const w = e.matches('.over') ? e.parentElement.clientWidth * .78 : e.matches('.huge,.biglab') ? 900 : e.clientWidth, h = e.matches('.tcard') ? 62 : e.matches('.stepc span') ? 90 : 1e4; for (let k = 1; k >= .55; k -= .05) { e.style.fontSize = ''; e.style.fontSize = parseFloat(getComputedStyle(e).fontSize) * k + 'px'; const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); if (b.width <= w && b.height <= h) return; } bad.push(`graphic ${s.n} (${s.type}): too many words in "${e.textContent.trim().slice(0, 50)}"`); });
    if (!s.r.points) all(s.stage, '.abs:not(.mover)', e => { const b = e.getBoundingClientRect(); if (b.width && (b.left < 8 || b.right > 1072 || b.bottom > P.card.y - 84 || b.top < 300)) bad.push(`graphic ${s.n} (${s.type}): doesn't fit, use fewer or shorter words${e.textContent.trim() ? ` ("${e.textContent.trim().slice(0, 40)}")` : ''}`); });
    s.el.style.display = 'none';
  }
  if (bad.length) throw Error([...new Set(bad)].join('\n'));
  return cues();
};

const SOUND = { ask: 'click', answer: 'pop', clear: 'swish', run: 'whoosh', mark: 'tick', rank: 'whoosh', say: 'pop', become: 'swish', go: 'click', trace: 'swish', drop: 'swish', band: 'tick', note: 'pop', fill: 'whoosh', write: 'tick', pick: 'pop', count: 'tick', point: 'pop', learn: 'swish', stuck: 'thud', to: 'tick', wide: 'whoosh', focus: 'whoosh', pulse: 'thud' };
function cues() { // every sound comes from something that moves on screen
  const c = [], seen = (s, t) => s.windows.some(([a, b]) => t >= a && t < b - .1);
  for (const s of S) {
    s.windows.forEach(([a]) => c.push({ t: a, what: `cut to ${s.type}`, sound: 'whoosh' }));
    if (!s.r.points) for (let k = 0; k < s.r.steps; k++) { const t = s.a + s.cue(k); if (seen(s, t)) c.push({ t, what: `${s.type}, step ${k + 1}`, sound: s.draws.some(e => +e.dataset.draw === k) ? 'swish' : s.r.snd || (k ? 'pop' : 'click') }); }
    else for (const g of s.given) if (seen(s, s.a + g)) c.push({ t: s.a + g, what: `${s.type}, label`, sound: 'pop' });
    for (const a of s.acts) if (seen(s, a.t)) c.push({ t: a.t, what: `${s.type}: ${a.do}`, sound: SOUND[a.do] || 'pop' });
  }
  titleEls.forEach(t => { if (!t.again && t.bar.length) c.push({ t: t.a + .35, what: 'title marked', sound: 'swish' }); });
  P.big.forEach(b => c.push({ t: b.a, what: `big word: ${b.text}`, sound: 'thud' }));
  return c.sort((a, b) => a.t - b.t);
}

const ease = x => { x = clamp(x); return x < .5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2; };
function camera(s, t) { // where the camera is, after every move so far
  const pts = s.r.points; let cam = [480, 410, 1]; if (!pts) return cam;
  const moves = s.acts.filter(a => a.t <= t && (a.do === 'wide' || a.do === 'focus' || (s.r.zoom && ['go', 'pick', 'write'].includes(a.do) && a.stay !== true)));
  moves.forEach((a, i) => {
    let to = [480, 410, 1]; if (a.do !== 'wide') { const on = [].concat(a.on ?? 0), c = on.map(k => pts[k]).reduce((p, q) => [p[0] + q[0] / on.length, p[1] + q[1] / on.length], [0, 0]); to = [c[0] - (a.side === 'left' ? 200 : a.side === 'right' ? -200 : 0), c[1], a.zoom || s.r.zoom || 1.6]; if (s.r.titleToo) to[1] = 612 - 175 / to[2]; else to[1] = clamp(to[1], 410 / to[2], 820 - 410 / to[2] + 40); }
    const k = ease(((i + 1 < moves.length ? Math.min(t, moves[i + 1].t) : t) - a.t + .12) / .75); cam = cam.map((v, j) => v + (to[j] - v) * k);
  });
  return cam;
}

window.seek = t => {
  const now = x => t >= x.a - 1e-4 && t < x.b - 1e-4, here = s => s.windows.find(([a, b]) => t >= a - 1e-4 && t < b - 1e-4), sc = S.find(here);
  for (const s of S) {
    s.el.style.display = s === sc ? 'block' : 'none'; if (s !== sc) continue;
    const [wa, wb] = here(s), lt = t - s.a, inn = clamp((t - wa) / .13), ex = clamp((wb - t) / .13), k = Math.min(inn, ex), [cx, cy, z] = camera(s, t), push = s.r.still ? 1 : 1 + .04 * (t - wa) / Math.max(3, wb - wa);
    s.stage.style.transform = `translateY(${(1 - ex) * (1 - ex) * -60}px) scale(${push * z}) translate(${480 - cx}px,${410 - cy}px)`; s.stage.style.filter = k < 1 ? `blur(${(1 - k) * 12}px)` : ''; s.stage.style.opacity = .25 + .75 * ex;
    for (const e of s.ins) {
      const q = lt - s.cue(+e.dataset.in), p = out(q / .6), has = c => e.classList.contains(c); e.style.opacity = clamp(q / .14); if (has('fadeonly')) continue;
      e.style.transform = `translate(-50%,-50%) translate(${has('side') ? (1 - p) * -120 : 0}px,${has('side') ? 0 : (1 - p) * (has('drop') ? -90 : 46)}px) scale(${has('side') || has('drop') ? 1 : .82 + .18 * back(q / .45)})`;
    }
    for (const e of s.draws) e.style.strokeDashoffset = 1 - out((lt - s.cue(+e.dataset.draw)) / .7);
    for (const e of s.bars) e.style.height = e.dataset.h * out((lt - s.cue(+e.dataset.bar)) / .8) + 'px';
    for (const e of s.grows) e.style.transform = `scaleX(${out((lt - s.cue(+e.dataset.grow) - .1) / .7)})`;
    for (const e of s.counts) { const v = +e.dataset.count, p = out(lt / Math.min(1.1, s.d * .5)), dec = (e.dataset.count.split('.')[1] || '').length; e.textContent = e.dataset.pre + (p > .995 ? v : v * p).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: v >= 1000 }) + e.dataset.post; }
    const acts = kind => s.acts.filter(a => a.do === kind && a.t <= t).map(a => ({ ...a, age: t - a.t }));
    if (s.r.move) s.r.move(s.stage, lt, s.d, s.cue, acts, s.given);
    const pu = acts('pulse').at(-1), pk = pu ? clamp(pu.age / .55) : 1; s.pulse.style.opacity = pk < 1 ? .75 * (1 - pk) : 0; s.pulse.style.transform = `translate(-50%,-50%) scale(${out(pk)})`;
  }
  const cam = sc && sc.r.titleToo ? camera(sc, t) : null;
  for (const x of titleEls) {
    const on = now(x) && sc; x.e.style.display = on ? 'block' : 'none'; if (!on) continue;
    const q = t - x.a + (x.again ? 9 : 0), ex = clamp((x.b - t) / .13); x.e.style.opacity = ex; x.e.style.transform = `translateY(${-(1 - ex) * 40}px)` + (cam && !x.text.startsWith('#') ? ` translate(${(480 - cam[0]) * cam[2]}px,${(cam[2] - 1) * -(760 - x.mid) + (410 - cam[1]) * cam[2]}px) scale(${cam[2]})` : '');
    const gap = Math.min(.075, .5 / x.w.length); x.w.forEach((w, i) => { const v = (q - i * gap) / .22; w.style.opacity = clamp(v); w.style.filter = v < 1 ? `blur(${(1 - clamp(v)) * 8}px)` : ''; }); x.bar.forEach(b => b.style.setProperty('--p', out((q - gap * x.w.length * .5) / .6)));
  }
  const big = P.big.find(now); bigEl.style.display = big ? 'block' : 'none';
  if (big) { if (bigEl.dataset.of !== big.text) { bigEl.dataset.of = bigEl.textContent = big.text; bigEl.style.transform = ''; shrink(bigEl, 960, .3); } bigEl.style.top = P.under + 'px'; bigEl.style.transform = `scale(${.8 + .2 * back((t - big.a) / .3)})`; bigEl.style.opacity = clamp((t - big.a) / .1); }
  const c = P.captions.find(now); capEl.style.display = c ? 'block' : 'none';
  if (c) { capEl.className = sc ? sc.theme === 'light' ? 'light' : 'dark' : 'face'; capEl.style.top = (sc ? P.card.y - 150 : P.under + (big ? 180 : 60)) + 'px'; const e = capEl.firstChild, p = out((t - c.a) / .14); e.innerHTML = c.soft ? `<em>${esc(c.text)}</em>` : esc(c.text); e.style.opacity = .35 + .65 * p; }
  cardEl.style.display = sc ? 'block' : 'none'; if (sc) cardEl.className = sc.theme === 'light' ? 'light' : 'dark';
  return true;
};
