/* slide-design-2 runtime: scales the 1920x1080 canvas, builds the chrome, renders the day charts,
   runs arrival motion, click reveals and count-ups. Modes: ?static&slide=N (one slide, finished state,
   for screenshots) and ?print (every slide stacked, for PDF). Keys: → PgDn Space Enter next,
   ← PgUp Backspace back, Home/End, F fullscreen. Clickers send PgDn/PgUp. */
(() => {
  const W = 1920, H = 1080
  const q = new URLSearchParams(location.search)
  const STATIC = q.has('static'), PRINT = q.has('print')
  const deck = document.querySelector('.deck')
  const slides = [...deck.querySelectorAll(':scope > .slide')]
  const N = slides.length
  const pad = (n) => String(n).padStart(2, '0')
  if (STATIC) document.documentElement.classList.add('static')
  if (PRINT) document.documentElement.classList.add('print')

  /* ---- chrome ---- */
  const [brandA, brandB] = (deck.dataset.brand || '|').split('|')
  slides.forEach((s, i) => {
    if (s.dataset.chrome === 'none') return
    const top = document.createElement('div')
    top.className = 'topbar'
    top.innerHTML = `<div class="lockup"><span class="mark"></span><span><b>${brandA}</b><i>${brandB}</i></span></div>` +
      `<span class="section">${s.dataset.section || ''}</span>`
    const foot = document.createElement('div')
    foot.className = 'foot'
    foot.innerHTML = `<span class="source">${s.dataset.source || ''}</span>` +
      `<span class="pager">${pad(i + 1)} / ${pad(N)}<span class="rail"><span style="width:${((i + 1) / N) * 100}%"></span></span></span>`
    s.prepend(top)
    s.append(foot)
  })

  /* ---- day charts: data-chart="day" | "cells", data-src = global holding {price[], plan[]} ---- */
  deck.querySelectorAll('[data-chart]').forEach((el) => {
    const src = window[el.dataset.src || 'DAY']
    if (!src) return
    const plan = el.dataset.plan !== undefined ? src.plan : null
    if (el.dataset.chart === 'cells') {
      el.classList.add('cells')
      el.innerHTML = src.plan.map((p, b) =>
        `<i class="cell${p > 0 ? ' buy' : p < 0 ? ' sell' : ''}" style="--b:${b}"></i>`).join('')
      return
    }
    const max = +(el.dataset.max || 10000), cap = el.dataset.cap ? +el.dataset.cap : null
    el.classList.add('daychart')
    const bars = src.price.map((v, b) => {
      const cls = plan && plan[b] > 0 ? 'buy' : plan && plan[b] < 0 ? 'sell' : (cap && v >= cap - 0.5 && el.dataset.markcap !== undefined ? 'cap' : '')
      return `<i class="dc-bar ${cls}" style="height:${(Math.min(v, max) / max) * 100}%;--b:${b}"></i>`
    }).join('')
    const capLine = cap ? `<div class="dc-cap" style="bottom:${(cap / max) * 100}%"><span>${el.dataset.caplabel || 'CAP'}</span></div>` : ''
    // data-mark="52" data-marky="50" data-marklabel="LOWEST<br>₹1,600" [data-markside="left"]: a leader from bar 52 up to y% with a label
    let mark = ''
    if (el.dataset.mark) {
      const b = +el.dataset.mark, h = (Math.min(src.price[b], max) / max) * 100, y = +(el.dataset.marky || h + 30)
      mark = `<div class="dc-mark${el.dataset.markside === 'left' ? ' left' : ''}" style="left:${((b + 0.5) / src.price.length) * 100}%;bottom:${h + 2}%;height:${y - h - 2}%"><span>${el.dataset.marklabel || ''}</span></div>`
    }
    const axis = (el.dataset.axis || '00,06,12,18,24').split(',').map((t) => `<span>${t}</span>`).join('')
    el.insertAdjacentHTML('afterbegin', `<div class="dc-plot">${bars}${capLine}${mark}</div><div class="dc-axis">${axis}</div>`)
  })

  /* ---- count-ups: data-count="97.7" data-dec="1" ---- */
  const fmt = (v, dec) => v.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec })
  function countUp(s) {
    s.querySelectorAll('[data-count]').forEach((el) => {
      const end = +el.dataset.count, dec = +(el.dataset.dec || 0), from = +(el.dataset.from || 0)
      if (STATIC || PRINT) { el.textContent = fmt(end, dec); return }
      const t0 = performance.now() + (+(el.dataset.delay || 250)), dur = 1300
      el.textContent = fmt(from, dec)
      const tick = (t) => {
        const k = Math.min(1, Math.max(0, (t - t0) / dur)), e = 1 - Math.pow(1 - k, 4)
        el.textContent = fmt(from + (end - from) * e, dec)
        if (k < 1 && s.classList.contains('active')) requestAnimationFrame(tick)
        else el.textContent = fmt(end, dec)
      }
      requestAnimationFrame(tick)
    })
  }

  if (PRINT) { slides.forEach((s) => { s.classList.add('active'); countUp(s) }); return }

  /* ---- stage ---- */
  function fit() {
    if (STATIC) return
    const k = Math.min(innerWidth / W, innerHeight / H)
    deck.style.transform = `translate(-50%, -50%) scale(${k})`
  }
  addEventListener('resize', fit)
  fit()

  let cur = -1
  const frags = (s) => [...s.querySelectorAll('.frag')]
  function show(i, { finished = false } = {}) {
    i = Math.max(0, Math.min(N - 1, i))
    if (cur >= 0) slides[cur].classList.remove('active')
    const s = slides[i]
    frags(s).forEach((f) => f.classList.toggle('shown', finished || STATIC))
    s.classList.remove('active'); void s.offsetWidth; s.classList.add('active')
    cur = i
    countUp(s)
    if (!STATIC) history.replaceState(null, '', `${location.search}#${i + 1}`)
  }
  function next() {
    const f = frags(slides[cur]).find((x) => !x.classList.contains('shown'))
    if (f) { f.classList.add('shown'); return }
    if (cur < N - 1) show(cur + 1)
  }
  function prev() {
    const on = frags(slides[cur]).filter((x) => x.classList.contains('shown'))
    if (on.length && !STATIC) { on[on.length - 1].classList.remove('shown'); return }
    if (cur > 0) show(cur - 1, { finished: true })
  }

  const start = parseInt(q.get('slide') || location.hash.slice(1) || '1', 10) - 1
  show(Number.isFinite(start) ? start : 0)
  if (STATIC) return

  addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const k = e.key
    if (['ArrowRight', 'PageDown', ' ', 'Enter', 'n', 'ArrowDown'].includes(k)) { e.preventDefault(); next() }
    else if (['ArrowLeft', 'PageUp', 'Backspace', 'p', 'ArrowUp'].includes(k)) { e.preventDefault(); prev() }
    else if (k === 'Home') show(0)
    else if (k === 'End') show(N - 1, { finished: true })
    else if (k === 'f' || k === 'F') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen() }
  })
  addEventListener('click', (e) => { (e.clientX < innerWidth * 0.25 ? prev : next)() })

  const hint = document.createElement('div')
  hint.className = 'hint on'
  hint.textContent = '→ / PgDn next · ← back · F fullscreen'
  document.body.append(hint)
  setTimeout(() => hint.classList.remove('on'), 2600)
})()
