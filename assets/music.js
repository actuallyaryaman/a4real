const REFRESH_MS = 60000;

function artworkURL(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash) return null;
    if (url.hostname === 'lastfm.freetls.fastly.net' && /^\/i\/u\/(?:\d{1,4}x\d{1,4}|\d{1,4}s)\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)$/.test(url.pathname)) return url.href;
    if (['cdn-images.dzcdn.net','e-cdns-images.dzcdn.net'].includes(url.hostname) && /^\/images\/cover\/[a-f0-9]{32}\/250x250-000000-80-0-0\.jpg$/.test(url.pathname)) return url.href;
    return null;
  } catch { return null; }
}
function appleURL(track) {
  try {
    const url = new URL(track.appleMusicUrl);
    if (url.protocol === 'https:' && url.hostname === 'music.apple.com' && !url.username && !url.password && !url.port && !url.hash &&
        (/^\/in\/album\/[1-9]\d{0,15}$/.test(url.pathname) && /^[1-9]\d{0,15}$/.test(url.searchParams.get('i')) && [...url.searchParams.keys()].every(k => k === 'i'))) return {url:url.href,matched:true};
  } catch {}
  return {url:'https://music.apple.com/in/search?term='+encodeURIComponent(text(track.artist)+' '+text(track.title)),matched:false};
}
const text = (value, fallback = '') => typeof value === 'string' ? Array.from(value).slice(0, 240).join('') || fallback : fallback;

export function mountMusic(card, {fetchImpl = window.fetch.bind(window), interval = REFRESH_MS} = {}) {
  card._stopMusic?.();
  const get = name => card.querySelector(`[data-music-${name}]`);
  let endpoint;
  try {
    endpoint = new URL(card.dataset.endpoint);
    const local = ['127.0.0.1','localhost'].includes(location.hostname) && endpoint.origin === location.origin && endpoint.protocol === 'http:';
    if ((!local && endpoint.protocol !== 'https:') || endpoint.username || endpoint.password || endpoint.pathname !== '/api/now-playing') return;
  } catch { return; }
  card.dataset.musicMounted='true';
  const key='on-rotation:v2:'+endpoint.origin, maxAge=14*86400000;
  const status=get('status'),title=get('track'),artist=get('artist'),art=get('art'),artLink=get('art-link'),titleToggle=get('toggle'),homeWork=card.parentElement?.querySelector('.home-work');
  let timer,expiryTimer,controller,lastGood,lastRequest=0,stopped=false,followups=0,identity='',shownTitle='';
  function snapshot(data) {
    if (!data || !['playing','recent'].includes(data.status) || !data.track || !Number.isFinite(Date.parse(data.checkedAt))) return null;
    if (Date.now()-Date.parse(data.checkedAt)>maxAge || Date.parse(data.checkedAt)>Date.now()+60000) return null;
    const track={};
    for (const field of ['title','artist','album','playedAt','artwork','artworkSource','appleMusicUrl']) track[field]=text(data.track[field]);
    track.appleMusicMatched=data.track.appleMusicMatched===true;
    return {expiresAt:text(data.expiresAt),status:data.status,checkedAt:data.checkedAt,stale:!!data.stale,enriching:!!data.enriching,track};
  }
  function quiet(empty=false) {
    clearTimeout(expiryTimer);
    card.dataset.state=empty?'empty':'unavailable'; status.textContent=empty?'Nothing yet':'Unavailable';
    title.hidden=true;title.removeAttribute('href');artist.hidden=true;artist.textContent='';
    art.hidden=true;art.removeAttribute('src');artLink.hidden=true;artLink.removeAttribute('href');
    shownTitle='';collapseTitle();syncTitleToggle();
  }
  function collapseTitle() {card.classList.remove('is-title-expanded');titleToggle.setAttribute('aria-expanded','false');titleToggle.textContent='Full title';if(homeWork)homeWork.style.marginTop='';}
  function syncTitleClearance() {
    if(!homeWork)return;
    homeWork.style.marginTop='';
    if(!card.classList.contains('is-title-expanded'))return;
    if(getComputedStyle(card).position!=='absolute')return;
    const gap=Math.ceil(card.getBoundingClientRect().bottom-homeWork.getBoundingClientRect().top+24);
    if(gap>0)homeWork.style.marginTop=gap+'px';
  }
  function syncTitleToggle() {
    if(title.hidden){titleToggle.hidden=true;return;}
    if(card.classList.contains('is-title-expanded')){titleToggle.hidden=false;return;}
    const clamped=title.clientHeight;
    card.classList.add('is-title-measuring');
    const full=title.scrollHeight;
    card.classList.remove('is-title-measuring');
    titleToggle.hidden=full<=clamped+1;
  }
  function render(data,stored=false) {
    clearTimeout(expiryTimer);
    const expires=Date.parse(data.expiresAt);
    const stale=stored || (Number.isFinite(expires) && Date.now()>=expires) || data.stale || Date.now()-Date.parse(data.checkedAt)>180000;
    const playing=data.status==='playing' && !stale, track=data.track;
    if(playing && Number.isFinite(expires)) {
      expiryTimer=setTimeout(()=>{retain();if(!document.hidden)update();},Math.max(0,expires-Date.now()));
    }
    card.dataset.state=playing?'playing':'recent';card.dataset.cached=String(!!stale);
    status.textContent=playing?'Now playing':stale && data.status==='playing'?'Last seen':'Last played';
    const name=text(track.title,'Unknown track'), by=text(track.artist,'Unknown artist'), apple=appleURL(track);
    title.hidden=false;title.textContent=name;title.title=name;
    if(shownTitle!==name){shownTitle=name;collapseTitle();}
    artist.hidden=false;artist.textContent=by;artist.title=by;
    for (const link of [title,artLink]) {
      link.href=apple.url;link.target='_blank';
      const tokens=(link.getAttribute('rel')||'').split(/\s+/).filter(Boolean);
      for (const token of ['noopener','noreferrer']) if (!tokens.some(t=>t.toLowerCase()===token)) tokens.push(token);
      link.setAttribute('rel',tokens.join(' '));
      link.setAttribute('aria-label',`${apple.matched?'Open':'Find'} ${name} by ${by} on Apple Music`);
    }
    artLink.title=`${apple.matched?'Open':'Find'} on Apple Music`;
    const image=artworkURL(track.artwork);
    if (image && art.getAttribute('src')!==image) {art.hidden=true;artLink.hidden=true;art.src=image;}
    else if (!image) {art.hidden=true;artLink.hidden=true;art.removeAttribute('src');}
    else if (art.complete && art.naturalWidth) {art.hidden=false;artLink.hidden=false;}
    requestAnimationFrame(syncTitleToggle);
  }
  function retain() {if(lastGood)render(lastGood,true);else quiet();}
  const imageLoaded=()=>{if(art.getAttribute('src')){art.hidden=false;artLink.hidden=!artLink.getAttribute('href');}};
  const imageFailed=()=>{art.hidden=true;artLink.hidden=true;};
  art.addEventListener('load',imageLoaded);art.addEventListener('error',imageFailed);
  const toggleTitle=()=>{
    if(card.classList.contains('is-title-expanded')){collapseTitle();requestAnimationFrame(syncTitleToggle);}
    else{card.classList.add('is-title-expanded');titleToggle.setAttribute('aria-expanded','true');titleToggle.textContent='Show less';requestAnimationFrame(syncTitleClearance);}
  };
  titleToggle.addEventListener('click',toggleTitle);
  const onResize=()=>{syncTitleToggle();syncTitleClearance();};window.addEventListener('resize',onResize);
  function schedule(delay=interval) {clearTimeout(timer);if(!stopped&&!document.hidden)timer=setTimeout(update,delay);}
  async function update() {
    if(stopped||document.hidden||controller)return;
    lastRequest=Date.now();const request=new AbortController();controller=request;
    const timeout=setTimeout(()=>request.abort(),8000);let delay=interval;
    try {
      const response=await fetchImpl(endpoint.href,{signal:request.signal,credentials:'omit',referrerPolicy:'no-referrer'});
      if(!response.ok)throw Error('Unavailable');
      const data=await response.json();if(stopped)return;
      if(data.status==='empty') {lastGood=null;try{localStorage.removeItem(key);}catch{}quiet(true);}
      else {
        const value=snapshot(data);if(!value)throw Error('Invalid response');
        // Keep verified optional fields while the same track is being enriched.
        if(value.enriching && lastGood && ['title','artist','album'].every(k=>value.track[k]===lastGood.track[k])) {
          if(!value.track.artwork)for(const field of ['artwork','artworkSource'])value.track[field]=lastGood.track[field];
          if(!value.track.appleMusicMatched && lastGood.track.appleMusicMatched)for(const field of ['appleMusicUrl','appleMusicMatched'])value.track[field]=lastGood.track[field];
        }
        lastGood=value;render(value);
        if(value.expiresAt)delay=Math.min(interval,30000);
        if(!value.stale)try{localStorage.setItem(key,JSON.stringify(value));}catch{}
        const next=value.track.artist+'\n'+value.track.title;
        if(next!==identity){identity=next;followups=0;}
        if((value.enriching||value.stale)&&followups<2){followups++;delay=2000;}
      }
    } catch {if(!stopped&&!document.hidden)retain();}
    finally {clearTimeout(timeout);controller=null;schedule(delay);}
  }
  function visibility(){clearTimeout(timer);if(!document.hidden && Date.parse(lastGood?.expiresAt)<=Date.now()){retain();update();return;}if(document.hidden)controller?.abort();else if(Date.now()-lastRequest>=interval)update();else schedule(interval-(Date.now()-lastRequest));}
  function offline(){controller?.abort();retain();}
  function online(){update();}
  document.addEventListener('visibilitychange',visibility);window.addEventListener('offline',offline);window.addEventListener('online',online);
  document.fonts?.ready.then(()=>{if(!stopped){syncTitleToggle();syncTitleClearance();}});
  try{lastGood=snapshot(JSON.parse(localStorage.getItem(key)));}catch{}
  if(lastGood)render(lastGood,true);
  else {card.dataset.state='loading';status.textContent='Checking';}
  update();
  const stop=()=>{stopped=true;clearTimeout(timer);clearTimeout(expiryTimer);controller?.abort();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('offline',offline);window.removeEventListener('online',online);window.removeEventListener('resize',onResize);titleToggle.removeEventListener('click',toggleTitle);collapseTitle();art.removeEventListener('load',imageLoaded);art.removeEventListener('error',imageFailed);delete card.dataset.musicMounted;};
  card._stopMusic=stop;return stop;
}
for(const card of document.querySelectorAll('[data-music]'))if(!card.dataset.musicMounted)mountMusic(card);
