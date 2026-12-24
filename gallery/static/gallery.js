const links=document.querySelectorAll('[data-view]')
links.forEach(link=>link.onclick=e=>{
 if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
 e.preventDefault()
 links.forEach(a=>a.setAttribute('aria-current',String(a===link)))
 document.querySelectorAll('.pane').forEach(el=>el.hidden=el.id!=='view'+link.dataset.view)
})
const deck=document.querySelector('.mixtapes[data-music]')
if(deck){
 const playlists=[...deck.querySelectorAll('.mix')]
 const song=playlists[0].cloneNode(true)
 playlists[0].classList.remove('mix-listening')
 song.hidden=true
 song.querySelector('text').textContent='♫'
 deck.insertBefore(song,playlists[0])
 const title=song.querySelector('.mix-title')
 const track=deck.querySelector('[data-music-track]')
 let selected=null
 function fit(){
  if(song.hidden)return
  title.classList.remove('is-long')
  title.classList.toggle('is-long',title.scrollWidth>title.clientWidth+1)
 }
 function show(){
  const active=!track.hidden && track.href.startsWith('https://music.apple.com/in/')
  const visible=selected || (active?song:playlists[0])
  for(const tape of [song,...playlists])tape.hidden=tape!==visible
  deck.classList.toggle('show-track',visible===song)
  if(active){
   song.href=track.href
   song.title=track.getAttribute('aria-label')
   song.setAttribute('aria-label',song.title)
   title.textContent=track.textContent
   fit()
  }
 }
 deck.querySelectorAll('figcaption button').forEach((button,i)=>button.onclick=()=>{
  const options=track.hidden?playlists:[song,...playlists]
  const index=options.findIndex(t=>!t.hidden)
  const next=options[(index+(i?1:-1)+options.length)%options.length]
  selected=next===song?null:next
  show()
 })
 new MutationObserver(show).observe(track,{childList:true,attributes:true})
 new ResizeObserver(fit).observe(song)
 show()
}
const scrollBox=document.querySelector('.cal-scroll')
if(scrollBox){
 const days=[...scrollBox.querySelectorAll('.days i')], readout=document.querySelector('.cal-foot output')
 let pos=days.length-1
 function showDay(n){
  days[pos].classList.remove('chosen')
  pos=Math.max(0,Math.min(days.length-1,n))
  days[pos].classList.add('chosen')
  readout.textContent=days[pos].dataset.label
 }
 function read(e){if(e.target.dataset.label)showDay(days.indexOf(e.target))}
 scrollBox.addEventListener('pointerover',read)
 scrollBox.addEventListener('click',read)
 scrollBox.addEventListener('focus',()=>showDay(pos))
 scrollBox.onkeydown=e=>{
  const delta={ArrowLeft:-7,ArrowRight:7,ArrowUp:-1,ArrowDown:1}[e.key]
  if(!delta)return
  e.preventDefault()
  showDay(pos+delta)
  days[pos].scrollIntoView({inline:'nearest',block:'nearest'})
 }
 function recent(){requestAnimationFrame(()=>scrollBox.scrollLeft=scrollBox.scrollWidth)}
 const trigger=document.querySelector('[data-view="2"]')
 trigger.addEventListener('click',recent)
 if(location.hash==='#github'){trigger.click();document.querySelector('.library').scrollIntoView()}
}

/* Sliding light pill for the masthead navigation and home view segments. */
(() => {
 const MOVE = 6
 const VERTICAL = 8
 const states = []
 let keyboardMode = false

 window.addEventListener('keydown', e => {
  if (e.key === 'Tab' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') keyboardMode = true
 }, true)
 window.addEventListener('pointerdown', () => { keyboardMode = false }, true)

 const hasCurrent = el => {
  const value = el.getAttribute('aria-current')
  return value !== null && value !== 'false' && value !== '0'
 }
 const closestLink = (node, root) => {
  const el = node instanceof Element ? node : node && node.parentElement
  const a = el && el.closest ? el.closest('a[href]') : null
  return a && root.contains(a) ? a : null
 }
 const directLinks = root => {
  const links = [...root.children].filter(el => el.tagName === 'A' && el.hasAttribute('href'))
  return links.length ? links : [...root.querySelectorAll('a[href]')]
 }
 const hrefOf = a => {
  try { return new URL(a.getAttribute('href'), location.href) } catch { return null }
 }
 const visibleLinks = state => state.links.filter(a => {
  if (a.hidden || !a.getClientRects().length) return false
  const style = getComputedStyle(a)
  return style.display !== 'none' && style.visibility !== 'hidden'
 })
 const pickLink = (links, x, y, horizontalOnly) => {
  let best = null
  let bestDistance = Infinity
  links.forEach(a => {
   const rect = a.getBoundingClientRect()
   if (rect.width <= 0 || rect.height <= 0) return
   const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0
   const dy = horizontalOnly || y == null ? 0 : y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0
   const distance = dx + dy * 2
   if (distance < bestDistance) { best = a; bestDistance = distance }
  })
  return best
 }
 const activeLink = state => state.links.find(hasCurrent) || null
 const desiredTarget = state => {
  if (state.drag && state.drag.moved && state.drag.target) return state.drag.target
  if (state.hover) return state.hover
  const focused = state.focus
  if (focused && (keyboardMode || (focused.matches && focused.matches(':focus-visible')))) return focused
  return activeLink(state)
 }
 const pillGeometry = (state, link) => {
  const rootRect = state.root.getBoundingClientRect()
  const rect = link.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return {
   x: rect.left - rootRect.left - state.root.clientLeft,
   y: rect.top - rootRect.top - state.root.clientTop,
   width: rect.width,
   height: rect.height
  }
 }
 const hidePill = state => {
  state.placedTarget = null
  state.pill.classList.remove('is-visible', 'is-placing')
  clearTimeout(state.appearTimer)
 }
 const place = (state, force = false) => {
  const pill = state.pill
  const target = desiredTarget(state)
  const geo = target ? pillGeometry(state, target) : null
  if (!geo) { hidePill(state); return }
  if (!force && target === state.placedTarget) return
  state.placedTarget = target
  const wasVisible = pill.classList.contains('is-visible')
  if (wasVisible) {
   pill.classList.remove('is-placing')
   clearTimeout(state.appearTimer)
  } else {
   pill.classList.add('is-placing')
   clearTimeout(state.appearTimer)
   state.appearTimer = setTimeout(() => pill.classList.remove('is-placing'), 200)
  }
  pill.style.width = Math.max(0, geo.width) + 'px'
  pill.style.height = Math.max(0, geo.height) + 'px'
  pill.style.transform = 'translate3d(' + geo.x + 'px,' + geo.y + 'px,0)'
  pill.classList.add('is-visible')
 }
 const refresh = (state, force = false) => place(state, force)
 const reconcileNav = root => {
  const links = directLinks(root)
  if (!links.length) return
  let openSource = links.find(a => a.classList.contains('open-source'))
  if (!openSource) {
   const candidates = links.filter(a => {
    const u = hrefOf(a)
    return u && u.origin === location.origin && /\/projects\.html$/.test(u.pathname) && u.hash === '#contributions'
   })
   openSource = candidates.find(a => { const u = hrefOf(a); return u && u.pathname === location.pathname }) || candidates[0] || null
  }
  const openUrl = openSource ? hrefOf(openSource) : null
  const sharesPath = !!(openUrl && openUrl.origin === location.origin && openUrl.pathname === location.pathname)
  const atContributions = sharesPath && location.hash === '#contributions'
  links.forEach(a => {
   const u = hrefOf(a)
   let current = false
   if (u && u.origin === location.origin && u.pathname === location.pathname) {
    current = sharesPath ? (a === openSource ? atContributions : !atContributions) : true
   }
   if (current) a.setAttribute('aria-current', 'page')
   else if (a.hasAttribute('aria-current')) a.removeAttribute('aria-current')
  })
 }

 const initSlider = (root, isNav) => {
  if (isNav) reconcileNav(root)
  const pill = document.createElement('span')
  pill.className = 'slider-pill'
  pill.setAttribute('aria-hidden', 'true')
  const state = {
   root, pill, isNav, links: [], hover: null, focus: null, drag: null,
   placedTarget: undefined, appearTimer: 0, blockClick: false, blockTimer: 0
  }
  root.classList.add('slider-ready', 'slider-init')
  root.appendChild(pill)
  state.links = directLinks(root)

  function armClickBlock(duration = 0) {
   state.blockClick = true
   clearTimeout(state.blockTimer)
   if (duration >= 0) state.blockTimer = setTimeout(() => { state.blockClick = false }, duration)
  }
  function cleanupDrag() {
   const drag = state.drag
   if (!drag) return
   state.drag = null
   root.classList.remove('is-dragging')
   window.removeEventListener('pointermove', onDragMove)
   window.removeEventListener('pointerup', onDragEnd)
   window.removeEventListener('pointercancel', onDragCancel)
   window.removeEventListener('blur', onWindowBlur)
   window.removeEventListener('keydown', onDragKey)
   if (drag.captured) {
    try { if (root.hasPointerCapture && root.hasPointerCapture(drag.id)) root.releasePointerCapture(drag.id) } catch {}
   }
  }
  function cancelDrag() {
   if (!state.drag) return
   cleanupDrag()
   place(state, true)
  }
  function onDragMove(e) {
   const drag = state.drag
   if (!drag || e.pointerId !== drag.id) return
   const dx = e.clientX - drag.startX
   const dy = e.clientY - drag.startY
   if (!drag.moved) {
    if (drag.pointerType !== 'mouse' && Math.abs(dy) > VERTICAL && Math.abs(dy) > Math.abs(dx)) {
     cancelDrag()
     return
    }
    if (Math.abs(dx) < MOVE) return
    if (Math.abs(dx) < Math.abs(dy)) return
    drag.moved = true
    root.classList.add('is-dragging')
    try { root.setPointerCapture(e.pointerId); drag.captured = true } catch {}
   }
   if (e.cancelable) e.preventDefault()
   const target = pickLink(visibleLinks(state), e.clientX, null, true)
   if (target) {
    drag.target = target
    place(state)
   }
  }
  function onDragEnd(e) {
   const drag = state.drag
   if (!drag || e.pointerId !== drag.id) return
   const target = pickLink(visibleLinks(state), e.clientX, null, true) || drag.target
   // Fast flicks can finish before a pointermove is delivered.
   const dx = Math.abs(e.clientX - drag.startX)
   const moved = drag.moved || (dx >= MOVE && dx > Math.abs(e.clientY - drag.startY))
   const pointerType = drag.pointerType
   const mods = { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey }
   cleanupDrag()
   if (moved && target) {
    if (pointerType === 'mouse') state.hover = target
    armClickBlock(0)
    if (mods.ctrlKey || mods.metaKey || mods.shiftKey) {
     try { window.open(target.href, '_blank', 'noopener') } catch {}
    } else {
     if (isNav) location.assign(target.href)
     else target.click()
    }
    if (isNav) {
     if (pointerType === 'mouse') place(state, true)
     setTimeout(() => { reconcileNav(root); refresh(state, true) }, 0)
    } else {
     place(state, true)
    }
   } else {
    if (pointerType === 'mouse' && target) state.hover = target
    place(state, true)
   }
  }
  function onDragCancel(e) {
   if (!state.drag || (e && e.pointerId !== state.drag.id)) return
   cancelDrag()
  }
  function onWindowBlur() { cancelDrag() }
  function onDragKey(e) {
   if (!state.drag || e.key !== 'Escape') return
   e.preventDefault()
   armClickBlock(-1)
   cancelDrag()
  }
  function onPointerDown(e) {
   if (e.pointerType === 'mouse' && e.button !== 0) return
   if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
   if (state.blockClick) { clearTimeout(state.blockTimer); state.blockClick = false }
   if (state.drag) cleanupDrag()
   const target = pickLink(visibleLinks(state), e.clientX, e.clientY, false)
   state.drag = {
    id: e.pointerId, pointerType: e.pointerType || 'mouse',
    startX: e.clientX, startY: e.clientY, target, moved: false, captured: false
   }
   window.addEventListener('pointermove', onDragMove, { passive: false })
   window.addEventListener('pointerup', onDragEnd)
   window.addEventListener('pointercancel', onDragCancel)
   window.addEventListener('blur', onWindowBlur)
   window.addEventListener('keydown', onDragKey)
   if (state.drag.pointerType === 'mouse' && target) {
    state.hover = target
    place(state)
   }
  }
  function onHoverMove(e) {
   if (state.drag) return
   if (e.pointerType && e.pointerType !== 'mouse') return
   const target = pickLink(visibleLinks(state), e.clientX, e.clientY, false)
   if (target && target !== state.hover) {
    state.hover = target
    place(state)
   }
  }
  function onHoverLeave(e) {
   if (state.drag) return
   if (e.pointerType && e.pointerType !== 'mouse') return
   if (state.hover) {
    state.hover = null
    place(state)
   }
  }
  function onFocusIn(e) {
   const a = closestLink(e.target, root)
   if (!a) return
   if (keyboardMode || (a.matches && a.matches(':focus-visible'))) {
    state.focus = a
    place(state)
   }
  }
  function onFocusOut(e) {
   if (!state.focus) return
   const next = e.relatedTarget instanceof Element ? e.relatedTarget : null
   if (!next || !root.contains(next)) {
    state.focus = null
    place(state)
   }
  }
  function onCaptureClick(e) {
   if (!state.blockClick || !e.isTrusted) return
   e.preventDefault()
   e.stopImmediatePropagation()
   state.blockClick = false
   clearTimeout(state.blockTimer)
  }
  function onBubbleClick(e) {
   if (!closestLink(e.target, root)) return
   if (isNav) setTimeout(() => { reconcileNav(root); refresh(state, true) }, 0)
   else refresh(state, true)
  }

  root.addEventListener('click', onCaptureClick, true)
  root.addEventListener('click', onBubbleClick)
  root.addEventListener('pointerdown', onPointerDown)
  root.addEventListener('pointermove', onHoverMove)
  root.addEventListener('pointerenter', onHoverMove)
  root.addEventListener('pointerleave', onHoverLeave)
  root.addEventListener('focusin', onFocusIn)
  root.addEventListener('focusout', onFocusOut)
  root.addEventListener('dragstart', e => { if (state.drag) e.preventDefault() })
  root.addEventListener('selectstart', e => { if (state.drag) e.preventDefault() })

  if (typeof ResizeObserver !== 'undefined') {
   const observer = new ResizeObserver(() => refresh(state, true))
   observer.observe(root)
   state.links.forEach(a => observer.observe(a))
  }
  const onResize = () => refresh(state, true)
  window.addEventListener('resize', onResize)
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(onResize).catch(() => {})

  refresh(state, true)
  requestAnimationFrame(() => {
   refresh(state, true)
   requestAnimationFrame(() => root.classList.remove('slider-init'))
  })
  return state
 }

 document.querySelectorAll('.masthead nav').forEach(root => {
  const state = initSlider(root, true)
  if (state) states.push(state)
 })
 document.querySelectorAll('.segments').forEach(root => {
  const state = initSlider(root, false)
  if (state) states.push(state)
 })

 const onLocationChange = () => {
  states.forEach(state => {
   if (state.isNav) reconcileNav(state.root)
   refresh(state, true)
  })
 }
 window.addEventListener('hashchange', onLocationChange)
 window.addEventListener('popstate', onLocationChange)
})();
