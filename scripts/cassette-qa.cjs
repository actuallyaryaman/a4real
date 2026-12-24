// Run after python3 build.py && python3 gallery/render.py with Playwright installed.
const {chromium}=require('playwright')
;(async()=>{
const b=await chromium.launch({executablePath:process.env.PORTFOLIO_BROWSER})
try {
const assert=require('node:assert/strict')
for(const width of [320,375,768,1440]){
 const p=await b.newPage({viewport:{width,height:930},reducedMotion:width===320?'reduce':'no-preference'})
 p.on('pageerror',e=>console.log(e.message))
 let cached=false
 let status='unavailable',title='Midnight City'
 await p.route('**/*',r=>{
 let u=new URL(r.request().url())
 if(u.pathname==='/api/now-playing')return r.fulfill({json:{status,checkedAt:new Date().toISOString(),track:status==='unavailable'?null:{title,artist:'M83'}}})
 return r.fulfill({path:'dist'+u.pathname})
 })
 const tape=p.locator('.mix:visible'), next=p.locator('.mixtapes figcaption button').last()
 for(const state of ['unavailable','playing','unavailable','recent']){
 status=state
 if(state==='recent')title='長い曲名 / A very long title with an incredibly long subtitle — Extended Version'
 await p.goto('https://preview.test/index.html')
 await p.waitForSelector('.mixtapes[data-state="'+(state==='unavailable'&&cached?'recent':state)+'"]',{timeout:3000})
 const got=await tape.locator('.mix-title').textContent()
 console.log(width,state,got.slice(0,12),await p.locator('.mix-status').innerText())
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 if(state==='playing'){
 assert.equal(got,title)
 assert((await tape.getAttribute('href')).startsWith('https://music.apple.com/in/'))
 assert.equal(await tape.locator('.reel').first().evaluate(el=>getComputedStyle(el).animationName),width===320?'none':'reel-turn')
 cached=true
 for(const text of ['After Hours','DHH','I Lau You',title]){
 await next.press('Enter')
 assert.equal(await tape.locator('.mix-title').innerText(),text)
 }
 }else if(state==='unavailable'){
 assert.equal(got,cached?title:'After Hours')
 }else assert.equal(got,title)
 }
 // Expiry must stop the reels even if the next fetch fails.
 if(width===375){
  await p.route('**/api/now-playing',r=>r.fulfill({json:{status:'playing',checkedAt:new Date().toISOString(),
    expiresAt:new Date(Date.now()+1200).toISOString(),track:{title:'Timer',artist:'Fixture'}}}),{times:1})
  status='unavailable'
  await p.goto('https://preview.test/index.html')
  await p.waitForSelector('.mixtapes[data-state="playing"]',{timeout:3000})
  await p.waitForSelector('.mixtapes[data-state="recent"]',{timeout:3500})
  assert.equal(await p.locator('[data-music-status]').textContent(),'Last seen')
  assert.equal(await tape.locator('.reel').first().evaluate(el=>getComputedStyle(el).animationName),'none')
 }
 await p.close()
}
}finally{await b.close()}
})()
