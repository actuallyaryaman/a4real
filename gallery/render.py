import heatmap
from cassette import collection
from pathlib import Path
from bs4 import BeautifulSoup as Soup
from html import escape
import shutil
base=Path(__file__).resolve().parent
source=site=base.parent/'dist'
shutil.copytree(base/'static',site,dirs_exist_ok=True)
def frag(html):return Soup(html,'html.parser')
def svg(paths):
 return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths+'</svg>'
icons=[svg(x) for x in ['<path d="M2 12h5l3-9 4 18 3-9h5"/>','<path d="m11 6-6 11h14L13 6"/><circle cx="12" cy="5" r="3" fill="#425265"/><circle cx="5" cy="17" r="3" fill="#425265"/><circle cx="19" cy="17" r="3" fill="#425265"/>','<path d="M3 12q9-14 18 0-9 14-18 0Z"/><circle cx="12" cy="12" r="3"/>','<path d="M5 4h14v16H5zM9 8h6M9 12h6M9 16h3"/>','<circle cx="6" cy="6" r="3"/><circle cx="18" cy="7" r="3"/><circle cx="6" cy="18" r="3"/><path d="M6 9v6m12-5q0 6-10 6"/>']]
def row(i,name,note,url):
 return f'<a class="row" href="{escape(url)}"><span class="tile">{icons[i]}</span><span><strong>{escape(name)}</strong><small>{escape(note)}</small></span><span aria-hidden="true">{"↗" if url.startswith("https") else "→"}</span></a>'
# Keep the cascade in order while avoiding four blocking stylesheet requests.
from hashlib import sha256
css = '\n'.join((site/name).read_text() for name in ('fonts.css','base.css','gallery.css','slider.css'))
(site/'portfolio.css').write_text(css)
version = sha256(css.encode()).hexdigest()[:12]
for file in source.glob('*.html'):
 s=Soup(file.read_text(),'html.parser')
 for el in s.select('link[rel=stylesheet], link[rel=preload][as=font]'):el.decompose()
 s.head.append(frag(f'''<link rel="stylesheet" href="portfolio.css?v={version}">
 <link rel="preload" href="inter.woff2" as="font" type="font/woff2" crossorigin>
 <link rel="preload" href="display.woff2" as="font" type="font/woff2" crossorigin>
 <link rel="preload" href="coast.webp" as="image">
 <script defer src="gallery.js"></script>'''))
 s.select_one('meta[name=theme-color]')['content']='#f5f5ed'
 s.select_one('.author-mark').replace_with(frag('<a class="brand" href="index.html" aria-label="Aryaman Srivastava, home"><svg viewBox="0 0 195 65" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.1" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(-5 98 32)"><path d="M5 44 Q46 -21 41 11 C38 27 33 46 40 46 M5 33 Q27 26 54 25 M46 41 L55 23 Q53 31 50 36 Q61 20 65 24 Q60 36 68 33 M73 24 C62 50 77 39 88 24 C83 40 73 66 63 55 Q57 47 93 33"/><path d="M106 27 C106 17 88 31 91 39 Q94 44 107 26 Q99 49 115 34 M115 34 L120 24 L114 40 Q136 10 127 36 Q148 12 138 34 Q135 44 149 33 M161 27 C161 17 143 31 146 39 Q149 44 162 26 Q154 49 170 34 L175 24 L169 40 Q192 11 183 34 Q180 43 193 35"/></g></svg></a>'))
 s.nav.select_one('a[href="index.html"]').decompose()
 s.nav.append(frag('<a class="open-source" href="projects.html#contributions"><span>Open source</span><span>Code</span></a>'))
 s.footer.select_one('h2').decompose();s.select_one('.footer-bottom').decompose()
 if file.name=='index.html':
  music=s.select_one('[data-music]').extract()
  info=music.select_one('.music-info')
  music.select_one('.music-playlist').string='Playlists ↗'
  cover=music.select_one(".music-cover").extract();info.extract()
  display=frag('<div class="display"></div>').div
  display.append(cover)
  display.append(info)
  bars=''.join(f'<i style="height:{n}%"></i>' for n in [12,23,32,17,44,63,90,42,21,51,69,44,24,37,15,56,80,51,28,14,38,24,56,73,44,17,32,40,15,18])
  display.append(frag(f'<a class="collection" href="blog-playlist.html"><span aria-hidden="true">{bars}</span>My playlists →</a>'))
  music.select_one('.music-playlist').insert_before(display)
  intro=s.select_one('.welcome-intro').get_text().replace('I study cybersecurity at NTU Singapore. ','MSc Cyber Security · NTU Singapore<br>')
  groups=[('Work','Selected work','projects.html',''.join(row(i,*r) for i,r in enumerate([('TRACE','I built the log checks and designed the investigation interface.','projects.html#trace'),('The Hidden Colouring','Can you prove you know a colouring without revealing it?','projects.html#hidden-colouring'),('Healthcare Q&A with LoRA','I fine-tuned small language models to answer healthcare questions.','projects.html#healthcare')]))),('Writing','Writing','blog.html',''.join(row(3,a.strong.text,a.span.text,a['href']) for a in s.select('.writing-pick'))),('GitHub','GitHub activity','projects.html#contributions',''.join(row(4,a.select_one('.change-meta').get_text(' ',strip=True).removesuffix(' ↗'),a.select_one('.change-title').text,a['href']) for a in s.select('.changes li a')))]
  tabs=''.join(f'<a href="{url}" data-view="{i}" aria-current="{"true" if not i else "false"}">{label}</a>' for i,(label,title,url,rows) in enumerate(groups))
  panes=''.join(f'<section class="pane" id="view{i}" {"" if not i else "hidden"}><h2>{title}</h2>{rows}<a class="all" href="{url}">All {["projects","writing","contributions"][i]} →</a></section>' for i,(_,title,url,rows) in enumerate(groups))
  s.main.clear()
  s.main.append(frag(f'''<div class="wrap welcome-art"><div><h1>Hi, I’m<br>Aryaman.</h1><p>I study cybersecurity at NTU Singapore. I run a homelab, write the occasional <a href="blog.html">Linux guide</a> and make <a href="blog-playlist.html">playlists</a>.</p><p class="role">Network Information Security @ PwC</p><div class="actions"><a class="primary" href="projects.html">See projects →</a><a href="mailto:mail@a4real.org">Email ↗</a></div></div>{collection(source)}</div><div class="wrap library"><div class="segments">{tabs}</div>{panes}</div><div class="wrap listening">{music}</div>'''))
  s.select_one("#view2 h2").insert_after(frag(heatmap.render()))
 shell=s.new_tag("div",attrs={"class":"sheet"})
 for el in [s.header,s.main,s.footer]:shell.append(el.extract())
 s.body.append(shell)
 if file.name=="index.html":
  script=s.select_one('script[data-source]').extract()
  del script['type']
  script.string='(()=>{'+script.string.replace('export function mountMusic','function mountMusic')+'})();'
  s.body.append(script)
 (site/file.name).write_text(str(s))
