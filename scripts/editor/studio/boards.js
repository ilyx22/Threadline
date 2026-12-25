// Boards: pictures that stay for the whole argument and change as it's told. This is the difference between
// "a nice graphic per sentence" and a video that explains something. Each one can be left and come back to, and keeps its state.
// acts = what changes, and on which spoken word: {"word": "scroll", "do": "drop", ...}. now(kind) gives the ones already reached.
const HOT = 'var(--ac2)', px = (x, y) => `left:${x}px;top:${y}px`;
const free = (x, y, html, cls = '', extra = '') => `<div class="abs ${cls}" style="${px(x, y)}" ${extra}>${html}</div>`;
const measure = d => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'path'); e.setAttribute('d', d); return e; };
const smooth = p => { // flat only at peaks and dips, so a climb reads as one climb
  const n = p.length, sl = p.slice(1).map(([x, y], i) => (y - p[i][1]) / (x - p[i][0])), m = p.map((_, i) => i === 0 ? sl[0] * .25 : i === n - 1 ? sl[n - 2] * .25 : sl[i - 1] * sl[i] <= 0 ? 0 : 2 * sl[i - 1] * sl[i] / (sl[i - 1] + sl[i]));
  return p.map(([x, y], i) => { if (!i) return `M${x} ${y}`; const [a, b] = p[i - 1], h = (x - a) * .4; return `C${a + h} ${b + m[i - 1] * h} ${x - h} ${y - m[i] * h} ${x} ${y}`; }).join('');
};
const count = (from, to, k) => Math.round(from + (to - from) * k).toLocaleString('en-US');
const typed = (text, k) => { const w = String(text).split(' '); return w.map((x, i) => `<span style="opacity:${clamp(k * w.length - i)}">${esc(x)}</span>`).join(' '); };
const linear = (age, dur) => clamp(age / dur);

Object.assign(SCENES, {
  arc(d) { // how something changes: attention, trust, a sales call. Not for real figures
    need(d, 'items'); max(d.items, 9); if (!d.items.every(i => i.at >= 0 && i.at <= 100)) throw Error('every item needs "at", a height from 0 to 100');
    const lab = (x, y, k) => { const pv = d.items[k - 1]?.at, nx = d.items[k + 1]?.at, a = d.items[k].at, way = k === 0 ? 'r' : pv < a && nx > a ? 'l' : pv > a && nx < a ? 'r' : pv > a ? 'd' : 'u', [dx, dy] = { r: [26, -34], l: [-26, -26], u: [0, -58], d: [0, 58] }[way]; return `<div class="abs lb ${way}" data-lab=${k} style="${px(x + dx, y + dy)}"><div class=chip>${esc(d.items[k].label)}</div></div>`; };
    const n = d.items.length, X0 = 110, X1 = d.end === 'floor' ? 800 : 850, Y = v => 610 - 4.7 * v, p = d.items.map((i, k) => [X0 + (X1 - X0) * k / Math.max(1, n - 1), Y(i.at)]), all$ = d.end === 'floor' ? [...p, [880, 612]] : p;
    const path = smooth(all$), total = measure(path).getTotalLength(), frac = p.map((_, k) => k ? measure(smooth(p.slice(0, k + 1))).getTotalLength() / total : 0);
    const fall = measure(`M${X0 + 6} 120C${X0 + 22} 430 ${X0 + 60} 570 ${d.lost ?? 500} 600`), fallLen = fall.getTotalLength(), bands = d.beats ? n : 4;
    return {
      points: p, titleToo: true, steps: 1, items: n,
      html: `<svg class=lines width=960 height=820 viewBox="0 0 960 820"><defs><linearGradient id=ax${d.key} gradientUnits=userSpaceOnUse x1=110 x2=890 y1=0 y2=0><stop offset=0 stop-color="var(--fg)"/><stop offset=.75 stop-color="var(--fg)"/><stop offset=1 stop-color="var(--fg)" stop-opacity=0 /></linearGradient><clipPath id="ck${d.key}"><rect data-clip x=0 y=0 width=0 height=${d.whole ? 820 : Y(45)} /></clipPath></defs>
        <g data-fill clip-path="url(#ck${d.key})" opacity=0><path d="${smooth(p)}L${p[n - 1][0]} 612L${X0} 612Z" fill="${HOT}"/></g>
        <path d="M${X0} 90V612" class="ln axis" pathLength=1 data-draw=0 /><path d="M${X0} 612H890" class="ln axis" pathLength=1 data-draw=0 style="stroke:url(#ax${d.key})"/>
        <path d="${path}" class="ln ${d.ghost ? 'ghost' : 'red'}" pathLength=1 data-base /><path d="${path}" class="ln hot2" pathLength=1 data-trace />
        <path d="${fall.getAttribute('d')}" class="ln hot2" pathLength=1 data-fall />${Array.from({ length: bands }, (_, i) => `<rect data-band=${i} y=626 height=14 rx=3 width=0 fill="#F5E62B"/>`).join('')}<path data-wire class="ln thin" pathLength=1 d="M0 0"/></svg>
        ${d.y ? `<div class="axl" style="left:${X0 - 34}px;top:350px;transform:translate(-50%,-50%) rotate(-90deg)">${esc(d.y)}</div>` : ''}${d.x ? `<div class=axl style="left:490px;top:668px;transform:translate(-50%,-50%)">${esc(d.x)}</div>` : ''}
        ${p.map(([x, y], k) => free(x, y, '<div class="dot s"></div>', '', `data-dot=${k}`) + (d.items[k].label ? lab(x, y, k) : '') + `<div class=pct style="left:${x - 24}px;top:${y}px" data-pct=${k}></div>`).join('')}
        ${free(0, 0, `<div class=eye>${ic('eye', 34)}<b></b></div>`, '', 'data-eye')}<div data-notes></div>${free(0, 0, `<em class=hand></em>`, '', 'data-hand')}`,
      move: (el, t, dur, cue, now, given) => {
        const back0 = now('wide').at(-1)?.t ?? -1, side = k => now(k).filter(a => a.t > back0), q = s => el.querySelector(s), b = 1 - Math.pow(1 - linear(t - .2, 1.1), 2), drop = now('drop')[0], fill = now('fill')[0], tr = now('trace');
        let to = 0; for (const a of tr) to += (frac[a.to ?? n - 1] - to) * out(a.age / 1.2);
        q('[data-base]').style.strokeDashoffset = 1 - b; q('[data-base]').style.opacity = drop ? 1 - .72 * out(drop.age / .5) : 1; q('[data-trace]').style.strokeDashoffset = 1 - to; q('[data-trace]').style.opacity = tr.length ? 1 : 0;
        all(el, '[data-dot]', e => { const k = +e.dataset.dot, s = clamp((b - frac[k]) * 14 + (k ? 0 : b * 9)), on = tr.length && to >= frac[k] - .004; e.style.opacity = s; e.style.transform = `translate(-50%,-50%) scale(${back(s) * (on ? 1.25 : 1)})`; });
        all(el, '[data-lab]', e => { const k = +e.dataset.lab, seen = d.items.slice(0, k).filter(i => i.label).length, when = given[seen] ?? .4 + frac[k] * 1.1, v = t - when; e.style.opacity = clamp(v / .14); e.style.transform = `translate(${e.classList.contains('r') ? 0 : e.classList.contains('l') ? -100 : -50}%,-50%) translateY(${(1 - out(v / .5)) * 22}px) scale(${.8 + .2 * back(v / .4)})`; });
        all(el, '[data-pct]', e => { const a = side('tag').find(a => a.on === +e.dataset.pct); e.style.opacity = a ? clamp(a.age / .2) : 0; if (a) e.textContent = a.text; });
        const eye = q('[data-eye]'); eye.style.opacity = drop ? clamp(drop.age / .2) : 0; q('[data-fall]').style.opacity = drop ? 1 : 0;
        if (drop) { const k = 1 - Math.pow(1 - linear(drop.age, drop.secs || 2.4), 2.2), o = fall.getPointAtLength(fallLen * k); q('[data-fall]').style.strokeDashoffset = 1 - k; eye.style.left = Math.min(o.x + 74, 850) + 'px'; eye.style.top = o.y - 34 + 'px'; eye.querySelector('b').textContent = count(drop.from ?? 1000, drop.to2 ?? drop.left ?? 100, k); eye.style.transform = 'translate(-50%,-50%)'; }
        q('[data-fill]').setAttribute('opacity', fill ? .8 : 0); if (fill) q('[data-clip]').setAttribute('width', 960 * linear(fill.age, fill.secs || 1.8));
        const bs = now('band'), hand = q('[data-hand]'); if (d.beats) all(el, '[data-band]', (e, i) => { const A = frac[i], B = i + 1 < n ? frac[i + 1] : 1, k = clamp((to - A) / (B - A)), x = p[i][0], x2 = i + 1 < n ? p[i + 1][0] : 890, up = i + 1 < n && d.items[i + 1].at > d.items[i].at; e.setAttribute('x', x + 1.5); e.setAttribute('width', Math.max(0, (x2 - x - 3) * k)); e.setAttribute('fill', up ? '#F5E62B' : '#9a9aa2'); }); else all(el, '[data-band]', (e, i) => { const a = bs[i]; if (!a) { e.setAttribute('width', 0); return; } const x = p[a.from][0], w = p[a.to][0] - x; e.setAttribute('x', x); e.setAttribute('width', w * out(a.age / .6)); });
        const lb = side('band').filter(a => a.label).at(-1); all(el, '.axl', e => { e.style.opacity = side('focus').length ? 1 - out(side('focus')[0].age / .3) : 1; }); hand.style.opacity = lb ? clamp((lb.age - .2) / .25) : 0; if (lb) { hand.firstChild.innerHTML = `${esc(lb.label)}<svg width=40 height=52 viewBox="0 0 40 52" fill=none stroke=currentColor stroke-width=2.6 stroke-linecap=round><path d="M3 46C16 46 28 40 26 30C24 22 14 26 18 32C24 38 32 24 30 6M23 14L30 5L37 13"/></svg>`; hand.style.left = p[lb.from][0] - 6 + 'px'; hand.style.top = '680px'; }
        const ns = side('note'), box = q('[data-notes]'); if (ns.length) { const [x, y] = p[ns[0].on ?? 0], nx = ns[0].side === 'right' ? x + 330 : x - 330, ny = Math.max(y + 70, 250); q('[data-wire]').setAttribute('d', `M${x} ${y}H${nx}V${ny - 30}`); q('[data-wire]').style.strokeDashoffset = 1 - out(ns[0].age / .6); box.innerHTML = ns.map((a, i) => { const v = a.age - .12; return `<div class=abs style="${px(nx, ny + i * 74)};opacity:${clamp(v / .14)};transform:translate(-50%,-50%) translateX(${(1 - out(v / .5)) * -40}px)"><div class=plate>${esc(a.text)}</div></div>`; }).join(''); } else { box.innerHTML = ''; q('[data-wire]').style.strokeDashoffset = 1; }
      },
    };
  },
  steps(d) { // up to 5 points as the map of the video: what's coming is blurred until it's said, the current one is lit
    need(d, 'items'); max(d.items, 5); const n = d.items.length, g = Math.min(170, 700 / n), y = i => 400 + (i - (n - 1) / 2) * g;
    return {
      points: d.items.map((_, i) => [480, y(i)]), steps: 1, items: n,
      html: d.items.map((t, i) => `<div class="abs" data-step=${i} style="${px(480, y(i))}"><div class=stepc><u></u><b>${String(i + 1).padStart(2, '0')}</b><span>${esc(t)}</span></div></div>`).join(''),
      move: (el, t, dur, cue, now) => { const go = now('go'), cur = go.at(-1), prev = go.at(-2);
        all(el, '[data-step]', e => { const i = +e.dataset.step, inn = out((t - .08 - i * .1) / .6), reached = go.find(a => a.on === i), lit = cur && cur.on === i ? out(cur.age / .5) : prev && prev.on === i ? 1 - out(cur.age / .4) : 0, idle = cur ? out(go[0].age / .4) : 0, c = e.firstChild;
          e.style.opacity = clamp((t - .08 - i * .1) / .15); e.style.transform = `translate(-50%,-50%) translateX(${(1 - inn) * -90}px) scale(${1 - .12 * idle * (1 - lit) + .04 * lit})`;
          c.style.setProperty('--box', Math.max(1 - idle, lit)); c.style.setProperty('--lit', lit); c.querySelector('span').style.filter = `blur(${(reached ? 1 - out(reached.age / .5) : 1) * 9}px)`; e.style.filter = `brightness(${1 - .35 * idle * (1 - lit)})`; }); },
    };
  },
  timeline(d) { // 5 to 10 points on a line. go moves the camera in to that point; wide pulls back to all of them
    need(d, 'items'); max(d.items, 10); const n = d.items.length, g = 740 / n, y = i => 45 + g * (i + .5), side = i => i % 2 ? 1 : -1;
    return {
      points: d.items.map((_, i) => [480 + side(i) * 150, y(i)]), zoom: 1.75, steps: 1, items: n,
      html: `<svg class=lines width=960 height=820 viewBox="0 0 960 820"><path d="M480 ${y(0)}V${y(n - 1)}" class="ln pale" pathLength=1 data-draw=0 /><path d="M480 ${y(0)}V${y(n - 1)}" class=ln pathLength=1 data-done style="stroke:var(--ac);stroke-width:5"/></svg>` + d.items.map((t, i) => `<div class=abs data-card=${i} style="${px(480 + side(i) * 232, y(i))}"><div class="tcard ${i % 2 ? 'r' : 'l'}">${esc(t)}</div></div><div class=abs data-node=${i} style="${px(480, y(i))}"><div class=node2>${i + 1}</div></div>`).join(''),
      move: (el, t, dur, cue, now) => { const go = now('go'), cur = go.at(-1); let done = 0; for (const a of go) done += ((n > 1 ? a.on / (n - 1) : 1) - done) * out(a.age / .7); el.querySelector('[data-done]').style.strokeDashoffset = 1 - done;
        all(el, '[data-card],[data-node]', e => { const i = +(e.dataset.card ?? e.dataset.node), v = t - .1 - i * .07, r = go.find(a => a.on === i), k = r ? out(r.age / .5) : 0; e.style.opacity = clamp(v / .15) * (cur && e.dataset.card != null && cur.on !== i ? 1 - .45 * out(cur.age / .5) : 1); e.style.transform = `translate(-50%,-50%) translateX(${e.dataset.card != null ? (1 - out(v / .6)) * side(i) * 60 : 0}px)`; if (e.dataset.card != null) e.firstChild.style.setProperty('--blur', (1 - k) * 5 + 'px'); else { e.firstChild.style.background = k > .3 ? 'var(--ac)' : ''; e.firstChild.style.boxShadow = k > .3 ? '0 0 26px var(--ac)' : ''; e.firstChild.style.color = k > .3 ? '#fff' : ''; } }); },
    };
  },
  loop(d) { // something that goes round: 3 or 4 stages of one cycle. go visits a stage, wide shows all of it
    need(d, 'items'); if (d.items.length !== 4) throw Error('a loop has exactly 4 items'); const at4 = [[215, 150], [745, 665], [745, 150], [215, 665]], cam = [[300, 330], [660, 480], [660, 330], [300, 480]];
    const inf = 'M480 405C400 270 330 245 265 245C170 245 110 320 110 405C110 490 170 565 265 565C330 565 400 540 480 405C560 270 630 245 695 245C790 245 850 320 850 405C850 490 790 565 695 565C630 565 560 540 480 405Z';
    return {
      points: cam, zoom: 1.55, steps: 1, items: 4,
      html: `<svg class=lines width=960 height=820 viewBox="0 0 960 820"><g data-tube style="filter:drop-shadow(0 0 26px var(--ac))"><path d="${inf}" pathLength=1 class="ln tube a"/><path d="${inf}" pathLength=1 class="ln tube b"/></g><path d="${inf}" class="flow" pathLength=100 /></svg>` + d.items.map((t, i) => `<div class=abs data-st=${i} style="${px(...at4[i])}"><div class=stage4><b>${i + 1}</b><span>${esc(t)}</span></div></div>`).join(''),
      move: (el, t, dur, cue, now) => { const go = now('go'), k = 1 - Math.pow(1 - linear(t, 1), 2), wide = now('wide').at(-1); all(el, '.tube', e => { e.style.strokeDashoffset = 1 - k; }); el.querySelector('.flow').setAttribute('stroke-dashoffset', -t * 9); el.querySelector('.flow').style.opacity = k * .8;
        all(el, '[data-st]', e => { const i = +e.dataset.st, v = t - .5 - i * .14, r = go.find(a => a.on === i), s = r ? out((r.age - .15) / .5) : wide && !go.length ? out((wide.age - i * .1) / .4) : 0; e.style.opacity = clamp(v / .12); e.style.transform = `translate(-50%,-50%) scale(${.8 + .2 * back(v / .35)})`; const sp = e.querySelector('span'); sp.style.opacity = s; sp.style.maxWidth = s * 380 + 'px'; }); },
    };
  },
  page(d) { // a page of writing. write puts real words on one line, on the word they're said
    need(d, 'lines'); max(d.lines, 9); const n = d.lines.length, g = 540 / n, y = i => 165 + g * (i + .5), w = [78, 34, 88, 62, 92, 70, 84, 46, 74];
    return {
      points: d.lines.map(() => [480, 410]), zoom: 1.1, steps: 1, items: n,
      html: `<div class=abs data-in=0 style="${px(480, 400)}"><div class=sheet><h3>${esc(d.title || '')}</h3></div></div>` + d.lines.map((t, i) => `<div class=pline style="left:150px;top:${y(i)}px"><i style="width:${w[i % 9]}%"></i><span>${esc(t || '')}</span></div>`).join(''),
      move: (el, t, dur, cue, now) => { const ws = now('write'), any = ws.length ? out(ws[0].age / .4) : 0; all(el, '.pline', (e, i) => { const a = ws.find(x => x.on === i), k = a ? out(a.age / .3) : 0, v = clamp((t - .25 - i * .05) / .2); e.style.opacity = v; e.firstChild.style.opacity = (1 - k) * (1 - .55 * any); e.firstChild.style.transform = `scaleX(${out((t - .25 - i * .05) / .5)})`; if (d.lines[i]) e.lastChild.innerHTML = a ? typed(d.lines[i], linear(a.age, a.secs || Math.max(.6, d.lines[i].split(' ').length * .16))) : ''; }); },
    };
  },
  clip(d) { // the real thing playing: their video, a call, a screen. Badge, caption and pointer go on top
    need(d, 'file', 'source'); const [x, y, w, h] = d.box;
    return {
      still: true, points: [[480, 400]], steps: 1, items: 0,
      html: `<div class=frame style="left:${x - 60}px;top:${y - 350}px;width:${w}px;height:${h}px">${d.picture ? `<img src="${d.file}">` : ''}</div>${d.tag ? free(480, y - 350, `<div class="chip dark2">${esc(d.tag)}</div>`) : ''}${free(480, y - 350 + (d.tag ? 64 : 0), `<div class=eye>${ic('eye', 34)}<b></b></div>`, '', 'data-eye')}${d.caption ? free(480, y - 350 + h - 46, `<div class=capbox></div>`, '', 'data-capbox') : ''}<svg class=lines width=960 height=820 viewBox="0 0 960 820"><path data-wire class="ln thin" pathLength=1 d="M0 0"/><circle data-pin r=9 fill="var(--ac)" stroke="#fff" stroke-width=3 opacity=0 /></svg>${free(0, 0, '<div class=capbox></div>', '', 'data-call')}`,
      move: (el, t, dur, cue, now) => { const c = now('count'), e = el.querySelector('[data-eye]'), a = c.at(-1); e.style.opacity = a ? clamp(c[0].age / .15) : 0; if (a) { const from = c.length > 1 ? c.at(-2).to : 0; e.querySelector('b').textContent = (a.pre || '') + (from + (a.to - from) * out(a.age / .8)).toLocaleString('en-US', { maximumFractionDigits: String(a.to).includes('.') ? 1 : 0 }) + (a.unit || ''); e.style.transform = `translate(-50%,-50%) scale(${.8 + .2 * back(c[0].age / .35)})`; }
        const cb = el.querySelector('[data-capbox]'); if (cb) { cb.style.opacity = clamp((t - .25) / .2); cb.firstChild.innerHTML = typed(d.caption, linear(t - .3, .8)); }
        const p = now('point')[0], l = el.querySelector('[data-call]'); l.style.opacity = p ? clamp((p.age - .2) / .2) : 0; el.querySelector('[data-pin]').setAttribute('opacity', p ? 1 : 0); if (p) { const X = x - 60 + w * (p.x ?? 50) / 100, Y = y - 350 + h * (p.y ?? 50) / 100, r = (p.x ?? 50) >= 50, tx = r ? 800 : 160; el.querySelector('[data-pin]').setAttribute('cx', X); el.querySelector('[data-pin]').setAttribute('cy', Y); el.querySelector('[data-wire]').setAttribute('d', `M${X} ${Y}L${(X + tx) / 2} ${Y - 90}H${tx}`); el.querySelector('[data-wire]').style.strokeDashoffset = 1 - out(p.age / .5); l.style.left = tx + 'px'; l.style.top = Y - 90 + 'px'; l.firstChild.innerHTML = typed(p.text, linear(p.age - .25, .7)); } },
    };
  },
  pair(d) { // the same thing done two ways. pick moves in on one side and says how it went
    need(d, 'left', 'right'); const s = [d.left, d.right], X = [250, 710], doc = (o) => o.file ? `<img src="${o.file}">` : `<h4>${title(o.title || '')}</h4>${(o.lines || ['', '', '', '']).map((l, j) => l ? `<p>${esc(l)}</p>` : `<i style="width:${[86, 62, 92, 48, 74][j % 5]}%"></i>`).join('')}`;
    return {
      points: X.map(x => [x, 390]), zoom: 1.3, steps: 1, items: 2,
      html: s.map((o, i) => `<div class=abs data-side=${i} style="${px(X[i], 390)}"><div class=phone2>${doc(o, i)}<div class=wash></div></div><div class=under>${esc(o.label || '')}</div><div class="verd">${esc(o.verdict || '')}</div></div>`).join('') + (d.vs === false ? '' : free(480, 390, '<div class=vs>vs</div>', '', 'data-vs')),
      move: (el, t, dur, cue, now) => { const ps = now('pick'), cur = ps.at(-1), vs = el.querySelector('[data-vs]'); if (vs) vs.style.opacity = clamp((t - .5) / .2) * (cur ? 1 - out(cur.age / .3) : 1);
        all(el, '[data-side]', e => { const i = +e.dataset.side, v = t - .1 - i * .18, r = ps.find(a => a.on === i), k = r ? out((r.age - .1) / .5) : 0, good = s[i].good, off = cur && cur.on !== i ? out(cur.age / .5) : 0; e.style.opacity = clamp(v / .15) * (1 - .7 * off); e.style.transform = `translate(-50%,-50%) translateY(${(1 - out(v / .7)) * 60}px)`; const w = e.querySelector('.wash'); w.style.background = good ? '#19d64e' : 'var(--ac)'; w.style.opacity = (r ? Math.max(.13, .75 * (1 - out((r.age - .15) / .9))) : 0) * (r && r.age > .1 ? 1 : 0); const q = e.querySelector('.verd'); q.style.opacity = k; q.style.background = good ? '#138a36' : 'var(--ac)'; q.style.transform = `scale(${.7 + .3 * back((r ? r.age - .15 : 0) / .4)})`; e.querySelector('.phone2').style.borderColor = r ? (good ? `rgba(43,210,103,${k})` : `color-mix(in srgb,var(--ac) ${k * 100}%,var(--edge))`) : ''; }); },
    };
  },
  tally(d) { // what keeps coming up. write fills in the rows, mark counts them, rank brings the winners up and numbers them, say answers one
    need(d, 'rows'); max(d.rows, 8); const n = d.rows.length, g = Math.min(90, 590 / n), y = i => 205 + g * i, keep = d.keep || 3;
    const order = d.rows.map((r, i) => i).sort((a, b) => d.rows[b].n - d.rows[a].n || a - b), rank = d.rows.map((_, i) => order.indexOf(i)), w = [64, 82, 48, 74, 58, 90, 52, 70];
    const marks = c => Array.from({ length: c }, (_, j) => `<path d="M${10 + j * 19} 8L${8 + j * 19} 48" class=mk pathLength=1 />`).join('');
    return {
      points: d.rows.map((_, i) => [480, y(rank[i])]), steps: 1, items: n,
      html: `<div class=abs data-in=0 style="${px(480, 435)}"><div class="sheet tal"><h3>${esc(d.title || '')}</h3></div></div>` + d.rows.map((r, i) => `<div class=trow data-row=${i}><u></u><b></b><div class=tq><i style="width:${w[i % 8]}%"></i><span>${esc(r.q)}</span></div><svg width=110 height=56 viewBox="0 0 110 56">${marks(r.n)}</svg></div>`).join('') + '<div data-say class=say></div>' + (d.tag ? `<div class="chip dark2 ex" data-ex>${esc(d.tag)}</div>` : ''),
      move: (el, t, dur, cue, now) => {
        const ws = now('write'), ms = now('mark'), rk = now('rank')[0], go = now('go'), cur = go.at(-1), wide = now('wide').at(-1), k = rk ? ease(rk.age / .9) : 0, said = now('say').at(-1), say = said && (!cur || said.t > cur.t - .1) ? said : null, on = cur && !(wide && wide.t > cur.t) ? cur.on : -1, hold = on >= 0 ? out(cur.age / .5) : 0;
        all(el, '[data-row]', e => { const i = +e.dataset.row, hit = l => l.find(a => a.on == null || [].concat(a.on).includes(i)), wr = hit(ws), mk = hit(ms), v = clamp((t - .3 - i * .09) / .2), top = rank[i] < keep, wa = wr ? wr.age - (wr.on == null ? i * .1 : 0) : -1;
          const Y = y(i) + (y(rank[i]) - y(i)) * k, lift = say && on >= 0 && rank[i] > rank[on] ? (say.kind === 'thought' ? 190 : 150) * out(say.age / .5) : 0; e.style.top = Y + lift + 'px'; e.style.visibility = Y + lift > 775 ? 'hidden' : ''; e.style.opacity = v * (k && !top ? 1 - .72 * k : 1) * (on >= 0 && i !== on ? 1 - .7 * hold : 1);
          e.querySelector('i').style.opacity = 1 - out(wa / .3); e.querySelector('i').style.transform = `scaleX(${out((t - .3 - i * .09) / .5)})`; const s = e.querySelector('span'); s.style.opacity = clamp(wa / .25); s.style.clipPath = `inset(-20px ${(1 - linear(wa, .7)) * 100}% -20px 0)`;
          all(e, '.mk', (p, j) => { p.style.strokeDashoffset = 1 - (mk ? out((mk.age - j * .16 - (mk.on == null || Array.isArray(mk.on) ? [].concat(mk.on ?? i).indexOf(i) * .12 : 0)) / .2) : 0); p.style.stroke = top && k ? 'var(--ac)' : ''; });
          const u = e.querySelector('u'), b = e.querySelector('b'); u.style.opacity = top ? k * (on >= 0 ? (i === on ? 1 : .4) : 1) : 0; b.textContent = top ? rank[i] + 1 : ''; b.style.opacity = top ? k : 0; });
        const s = el.querySelector('[data-say]'); if (say && on >= 0 && say.age > 0) { s.className = 'say ' + (say.kind || 'reply'); s.style.top = y(rank[on]) + (say.kind === 'thought' ? 66 : 46) + 'px'; s.style.opacity = clamp(say.age / .15) * (wide && wide.t > say.t ? 1 - out(wide.age / .3) : 1); s.style.transform = `scale(${.85 + .15 * back(say.age / .35)})`; s.innerHTML = (say.kind === 'thought' ? `<span class=think><s></s><s></s><s></s>${ic('user', 54)}</span>` : '') + typed(say.text, linear(say.age - .1, say.secs || Math.max(.8, say.text.split(' ').length * .2))); } else s.style.opacity = 0;
        const x = el.querySelector('[data-ex]'); if (x) x.style.opacity = ws.length ? clamp(ws[0].age / .2) : 0;
      },
    };
  },
  checks(d) { // questions with a place for each answer, so a missing answer can be seen. ask, answer (bad or good), clear, run (a pile goes through, slots stay empty)
    need(d, 'rows'); max(d.rows, 4); const n = d.rows.length, g = 720 / n, y = i => 60 + g * i, sh = Math.min(118, g - 96), N = Math.min(d.pile || 20, 24);
    return {
      points: d.rows.map((_, i) => [480, y(i) + g / 2]), steps: 1, items: n,
      html: d.rows.map((r, i) => `<div class=ck data-ck=${i} style="top:${y(i)}px"><div class=cki>${ic(r.icon || 'question', 50)}</div><div class=ckq>${esc(r.q)}</div><div class=slot style="height:${sh}px"><svg width=100% height=100%><rect x=3 y=3 rx=16 width=99% height=${sh - 6} /></svg><span></span><em>${ic('x', 54)}</em></div></div>`).join('')
        + `<svg class=lines width=960 height=820 viewBox="0 0 960 820">${Array.from({ length: N }, (_, j) => `<g data-v=${j} opacity=0><rect x=-19 y=-26 width=38 height=52 rx=7 fill="#f0f0f2"/><rect x=-13 y=-18 width=26 height=5 rx=2 fill="#17171a"/><rect x=-13 y=-8 width=26 height=12 rx=2 fill="var(--ac)"/><rect x=-13 y=9 width=26 height=11 rx=3 fill="#26262c"/></g>`).join('')}</svg>`,
      move: (el, t, dur, cue, now) => {
        const asks = now('ask'), clr = now('clear').at(-1), run = now('run').at(-1), ans = now('answer'), gone = clr ? clr.t : -1, T = 2.4, rk = run ? run.age / (run.secs || T) : -1, focus = now('go').at(-1);
        all(el, '[data-ck]', e => {
          const i = +e.dataset.ck, a = asks.find(x => x.on == null || x.on === i), v = clamp((t - .15 - i * .14) / .2), k = a ? out(a.age / .4) : 0, r = ans.filter(x => x.on === i && x.t > gone).at(-1), was = clr && ans.filter(x => x.on === i && x.t <= gone).at(-1), hit = rk >= 0 ? clamp((rk - (i + .6) / (n + .4)) * 8) : 0, q = s => e.querySelector(s);
          e.style.opacity = v * (focus && focus.t > (run ? run.t : -1) && focus.t > gone ? focus.on === i ? 1 : .3 : 1); e.style.transform = `translateY(${(1 - out((t - .15 - i * .14) / .6)) * 40}px)`;
          q('.ckq').style.opacity = k; q('.ckq').style.clipPath = `inset(-20px ${(1 - (a ? linear(a.age, .6) : 0)) * 100}% -20px 0)`; q('.cki').style.background = a ? 'var(--ac)' : ''; q('.cki').style.opacity = .35 + .65 * k;
          const shown = r || (was && clr.age < .3 ? was : null), s = q('.slot>span'), off = !r && was ? 1 - clr.age / .3 : 1, held = shown ? clamp(off) : 0; s.innerHTML = shown ? typed(shown.text, linear(shown.age, Math.max(.4, shown.text.split(' ').length * .16))) : ''; s.style.opacity = shown ? clamp(shown.age / .12) * clamp(off) : 0;
          const bad = r && !r.good && r.age > .35 ? out((r.age - .35) / .35) : 0, good = r && r.good ? out(r.age / .4) : 0; q('.slot').style.background = good ? `rgba(25,160,70,${.75 * good})` : shown ? `rgba(255,255,255,${.1 * held})` : ''; s.style.textDecorationColor = 'var(--ac)'; s.style.textDecorationLine = bad > .2 && r.strike !== false ? 'line-through' : 'none'; s.style.filter = `brightness(${1 - .25 * bad})`;
          const rect = q('.slot rect'); rect.style.stroke = bad || hit > .05 ? 'var(--ac)' : ''; rect.style.strokeWidth = 3 + 3 * hit * (1 - clamp((rk - 1.1) * 2) * .4); rect.style.strokeDasharray = shown ? 'none' : '16 13'; rect.style.filter = hit > .05 ? 'drop-shadow(0 0 14px var(--ac))' : '';
          const x = q('.slot em'); x.style.opacity = Math.max(bad, 0); x.style.transform = `translateY(-50%) scale(${.5 + .5 * back((r ? r.age - .35 : 0) / .35)})`;
        });
        all(el, '[data-v]', e => { const j = +e.dataset.v, k = rk < 0 ? -1 : (rk * 1.25 - j / N * .35); if (k <= 0 || k >= 1) { e.setAttribute('opacity', 0); return; } const Y = -40 + 860 * k, sway = Math.sin(j * 2.4) * 250 + Math.sin(k * 6 + j) * 24; e.setAttribute('opacity', clamp(k * 8) * clamp((1 - k) * 8)); e.setAttribute('transform', `translate(${500 + sway} ${Y}) rotate(${Math.sin(j * 1.7 + k * 4) * 14})`); });
      },
    };
  },
  fork(d) { // they expect A, and you go to B
    need(d, 'a', 'b'); const R = 'M900 800C760 620 700 520 590 380C510 270 560 150 860 120', L = 'M60 800C200 620 280 520 370 380C440 270 400 150 100 120';
    return {
      points: [[250, 200], [710, 200]], steps: 1, items: 2,
      html: `<svg class=lines width=960 height=820 viewBox="0 0 960 820"><path d="${L}" class="road1" data-l /><path d="${R}" class="ln" pathLength=1 data-r style="stroke-width:9"/><g data-dot2 transform="translate(480 620)"><path d="M0 0L-70 -190A203 203 0 0 1 70 -190Z" fill="url(#beam${d.key})"/><circle r=22 fill="var(--fg)"/></g><defs><linearGradient id=beam${d.key} x1=0 x2=0 y1=1 y2=0><stop offset=0 stop-color="var(--fg)" stop-opacity=.85 /><stop offset=1 stop-color="var(--fg)" stop-opacity=0 /></linearGradient></defs></svg>${free(170, 75, `<div class=biglab>${esc(d.a)}</div>`, '', 'data-a')}${free(780, 75, `<div class=biglab>${esc(d.b)}</div>`, '', 'data-b')}`,
      move: (el, t, dur, cue, now) => { const q = s => el.querySelector(s), go = now('go'), a = go.find(x => x.on === 0), b = go.find(x => x.on === 1), kb = b ? back(b.age / .5) : 0, ka = a ? out(a.age / .6) : 0; q('[data-l]').style.opacity = clamp((t - .1) / .4) * (1 - .6 * clamp(kb)); q('[data-r]').style.strokeDashoffset = 1 - out((t - .3) / .9); q('[data-r]').style.stroke = b ? '#8BE05A' : ''; q('[data-r]').style.filter = b ? 'drop-shadow(0 0 18px #7ADB3E)' : ''; q('[data-dot2]').style.opacity = clamp((t - .6) / .2); q('[data-dot2]').setAttribute('transform', `translate(480 620) rotate(${-34 * ka * (1 - kb) + 36 * kb})`); q('[data-a]').style.opacity = ka * (1 - .55 * clamp(kb)); q('[data-b]').style.opacity = clamp(kb); },
    };
  },
  meter(d) { // how much of something, or how long. to fills it to a value that is said out loud
    need(d, 'max'); const bar = d.kind !== 'dial';
    return {
      points: [[480, 400]], steps: 1, items: 0,
      html: (d.over ? free(480, 180, `<div class=biglab>${esc(d.over)}</div>`, '', 'data-in=0') : '') + (bar ? `<div class=track data-in=0 style="${px(480, 400)}"><i></i><u></u></div>` : `<svg class=lines width=960 height=820 viewBox="0 0 960 820"><path d="M230 500A250 250 0 0 1 730 500" class="dial" /><path d="M230 500A250 250 0 0 1 730 500" class="dial on" pathLength=1 data-d /></svg>`) + free(480, bar ? 500 : 440, '<div class=mid></div>', '', 'data-v') + (d.label ? free(480, bar ? 590 : 540, `<div class="tag">${esc(d.label)}</div>`) : ''),
      move: (el, t, dur, cue, now) => { let v = 0; for (const a of now('to')) v += (a.value - v) * out(a.age / .9); const k = v / d.max; if (bar) { el.querySelector('.track i').style.width = k * 100 + '%'; el.querySelector('.track u').style.left = k * 100 + '%'; } else el.querySelector('[data-d]').style.strokeDashoffset = 1 - k; el.querySelector('[data-v] div').textContent = `${d.pre || ''}${Math.round(v).toLocaleString('en-US')}${d.unit || ''}`; },
    };
  },
  grid(d) { // a pile of the same thing, so a number is felt. pick lights some of them
    need(d, 'n'); const n = d.n; if (n < 2 || n > 24) throw Error('"n" is 2 to 24'); const cols = n <= 6 ? n : n <= 12 ? 4 : 6, rows = Math.ceil(n / cols), w = Math.min(150, 760 / cols - 20), h = Math.min(w * 1.5, 640 / rows - 20);
    const P$ = Array.from({ length: n }, (_, i) => { const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols); return [480 + (i % cols - (inRow - 1) / 2) * (w + 20), 390 + (r - (rows - 1) / 2) * (h + 20)]; });
    return {
      points: P$, steps: 1, items: n,
      html: P$.map(([x, y], i) => `<div class=abs data-c=${i} style="${px(x, y)}"><div class="mini ${d.icon ? 'ico' : ''}" style="width:${w}px;height:${h}px">${d.icon ? ic(d.icon, Math.min(w, h) * .5) : '<i></i><i></i><i></i><s></s>'}</div></div>`).join('') + (d.label ? free(480, 790, `<div class=lab2>${esc(d.label)}</div>`, '', 'data-in=0') : ''),
      move: (el, t, dur, cue, now) => { const ps = now('pick'), be = now('become'), un = now('clear').at(-1), fade = un ? 1 - out(un.age / .6) : 1; all(el, '[data-c]', e => { const i = +e.dataset.c, v = t - .05 - i * Math.min(.07, 1 / n), hit = ps.filter(a => [].concat(a.on).includes(i)).at(-1), any = ps.length ? out(ps[0].age / .5) : 0, k = hit ? out(hit.age / .4) : 0; e.style.opacity = clamp(v / .12) * (hit ? 1 : 1 - .72 * any); e.style.transform = `translate(-50%,-50%) scale(${.7 + .3 * back(v / .35) + .1 * k})`; e.firstChild.style.setProperty('--t', hit ? (hit.good === false ? 'var(--ac)' : '#19d64e') : 'transparent'); e.firstChild.style.setProperty('--tk', k * (un && hit && hit.t < un.t ? fade : 1)); const b = be.find(a => [].concat(a.on).includes(i)); if (b) { const j = [].concat(b.on).indexOf(i), r = clamp((b.age - j * .16) / .5), h = e.firstChild; e.style.transform += ` rotateY(${r < .5 ? r * 180 : (1 - r) * -180}deg)`; if (r >= .5 !== (h.dataset.now === b.icon)) { h.dataset.now = r >= .5 ? b.icon : ''; h.innerHTML = ic(r >= .5 ? b.icon : d.icon, Math.min(w, h.clientHeight) * .5); } if (!hit || hit.t < b.t) h.style.setProperty('--t', 'var(--ac)'); h.style.setProperty('--tk', hit && hit.t > b.t ? k * (un && hit.t < un.t ? fade : 1) : out((r - .5) * 2) * (un && b.t < un.t ? fade : 1)); e.style.opacity = 1; } else if (be.length) e.style.opacity = +e.style.opacity * (1 - .6 * out(be[0].age / .5)); }); },
    };
  },
  figure(d) { // a person working, and what's in their head. learn = it goes in; stuck = it doesn't
    return {
      points: [[480, 420]], steps: 1, items: 0,
      html: `<svg class=lines width=960 height=820 viewBox="0 0 960 820"><defs><linearGradient id=body${d.key} x1=0 x2=1 y1=0 y2=1><stop offset=0 stop-color="#f4f4f6"/><stop offset=.45 stop-color="#8d8d96"/><stop offset=1 stop-color="#2b2b31"/></linearGradient></defs><g data-man style="filter:drop-shadow(0 0 22px rgba(255,255,255,.28))"><circle cx=520 cy=395 r=62 fill="url(#body${d.key})"/><path d="M455 690C440 560 470 470 548 462C640 455 690 540 690 690Z" fill="url(#body${d.key})"/><path d="M500 520C440 560 400 600 352 626L372 652C440 632 500 610 548 574Z" fill="#c9c9d0"/><path d="M620 700V560C700 560 742 600 742 700Z" fill="#26262c" stroke="#8d8d96" stroke-width=2 /><path d="M262 520L286 640H392" fill=none stroke="#e8e8ee" stroke-width=9 stroke-linecap=round stroke-linejoin=round /><path d="M180 660H760" stroke="#6b6b74" stroke-width=6 stroke-linecap=round /></g><path d="M520 90V170" class="ln" pathLength=1 data-beam style="stroke:#7CF03A;stroke-width:7;filter:drop-shadow(0 0 14px #7CF03A)"/></svg><div class=abs data-brain style="${px(520, 240)}">${ic('brain', 170, 'style="stroke-width:1.1"')}</div>${d.from ? free(520, 60, `<div class=chip>${esc(d.from)}</div>`, '', 'data-from') : ''}${d.label ? free(480, 750, `<div class="tag big">${esc(d.label)}</div>`, '', 'data-in=0') : ''}${free(700, 230, '<div class=q>?</div>', '', 'data-q')}`,
      move: (el, t, dur, cue, now) => { const q = s => el.querySelector(s), l = now('learn')[0], s = now('stuck')[0], k = l ? out((l.age - .25) / .8) : 0, st = s ? out(s.age / .4) : 0; q('[data-man]').style.opacity = clamp(t / .3); q('[data-beam]').style.strokeDashoffset = 1 - (l ? out(l.age / .5) : 0); const b = q('[data-brain]'); b.style.opacity = clamp((t - .2) / .2); b.style.transform = `translate(-50%,-50%) scale(${1 + .06 * Math.sin(t * 3) * k})`; b.style.color = st ? 'var(--ac)' : k > .02 ? `color-mix(in srgb,#7CF03A ${k * 100}%,var(--fg))` : 'var(--fg)'; b.style.filter = `drop-shadow(0 0 ${14 + 30 * Math.max(k, st)}px currentColor)`; q('[data-q]').style.opacity = st; if (q('[data-from]')) q('[data-from]').style.opacity = clamp((t - .3) / .2); },
    };
  },
});
