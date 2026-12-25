const deck=document.querySelector('.mixtapes[data-music]')
if(deck){
 const song=deck.querySelector('.mix')
 const title=song.querySelector('.mix-title')
 const track=deck.querySelector('[data-music-track]')
 function fit(){
  title.classList.remove('is-long')
  title.classList.toggle('is-long',title.scrollWidth>title.clientWidth+1)
 }
 function show(){
  const active=!track.hidden && track.href.startsWith('https://music.apple.com/in/')
  deck.classList.toggle('show-track',active)
  if(active){
   song.href=track.href
   song.target='_blank'
   const tokens=[]
   for(const value of [song.getAttribute('rel'),track.getAttribute('rel')])for(const token of (value||'').split(/\s+/).filter(Boolean))if(!tokens.includes(token))tokens.push(token)
   for(const token of ['noopener','noreferrer'])if(!tokens.some(t=>t.toLowerCase()===token))tokens.push(token)
   song.setAttribute('rel',tokens.join(' '))
   song.title=track.getAttribute('aria-label')
   song.setAttribute('aria-label',song.title)
   title.textContent=track.textContent
   fit()
  }else{
   song.removeAttribute('href')
   song.removeAttribute('title')
   song.setAttribute('aria-label','Listening')
   title.textContent=''
  }
 }
 new MutationObserver(show).observe(track,{childList:true,attributes:true})
 new ResizeObserver(fit).observe(song)
 show()
}
