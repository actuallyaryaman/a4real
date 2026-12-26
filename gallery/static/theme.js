(()=>{
 const root=document.documentElement
 try{if(localStorage.getItem('theme')==='light')root.dataset.mode='light'}catch{}
 function reflect(){
  const dark=root.dataset.mode==='dark'
  document.querySelector('meta[name=theme-color]').content=dark?'#0d172a':'#f5f5ed'
  document.querySelector('.theme-switch').setAttribute('aria-pressed',String(dark))
 }
 document.addEventListener('DOMContentLoaded',reflect)
 document.addEventListener('click',event=>{
  if(!event.target.closest('.theme-switch'))return
  // Freeze link color transitions for two frames so tab labels don't render dim
  // against the freshly swapped slider pill while the palette changes.
  root.dataset.themeSwitch=''
  root.dataset.mode=root.dataset.mode==='dark'?'light':'dark'
  try{localStorage.setItem('theme',root.dataset.mode)}catch{}
  reflect()
  requestAnimationFrame(()=>requestAnimationFrame(()=>delete root.dataset.themeSwitch))
 })
})()
