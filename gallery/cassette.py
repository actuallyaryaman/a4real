from pathlib import Path
from bs4 import BeautifulSoup
from html import escape

def collection(source, *, endpoint='', state='unavailable', status='Unavailable'):
 links={a.text.strip():a['href'] for a in BeautifulSoup((source/'blog-playlist.html').read_text(),'html.parser').select('a[href^="https://music.apple.com/"]')}
 tapes=''
 for n,(name,ink,accent) in enumerate([('After Hours','#214d59','#df7a4e'),('DHH','#882f29','#eebf68'),('I Lau You','#485479','#e3a5a7')]):
  assert name in links
  reels=''
  for x in (123,297):
   teeth=''.join(f'<rect x="-3" y="-22" width="6" height="10" rx="1" fill="#ede8d9" transform="rotate({i*60})"/>' for i in range(6))
   reels+=f'<g transform="translate({x},114)"><g class="reel"><circle r="29" fill="#090f12"/><circle r="24" fill="#e9e5da"/><circle r="18" fill="#243037"/>{teeth}</g></g>'
  screws=''.join(f'<g transform="translate({x} {y}) rotate(28)"><circle r="7" fill="#12191a"/><circle r="5" fill="#96998e"/><path d="M-4 0H4M0 -4V4" stroke="#303a37" stroke-width="2"/></g>' for x,y in [(14,14),(406,14),(14,250),(406,250),(210,203)])
  playlist_href=escape(links[name])
  label=escape(f'Listen to {name} on Apple Music')
  title=escape(name)
  listening=' mix-listening' if not n else ''
  tapes+=f'''<a class="mix{listening}" href="{playlist_href}" {'hidden' if n else ''} aria-label="{label}"><svg viewBox="0 0 420 270" width="420" height="270" aria-hidden="true" focusable="false">
  <rect width="420" height="269" rx="15" fill="#10181b"/><rect x="2" y="2" width="416" height="260" rx="13" fill="#263237" stroke="#536064" stroke-width="2"/>
  <rect x="24" y="15" width="372" height="176" rx="10" fill="#f5eed9" stroke="#141918" stroke-width="4"/>
  <path d="M26 66H394V174H26Z" fill="{ink}"/><path d="M26 133H394V146H26Z" fill="{accent}"/><path d="M26 151H394V157H26Z" fill="#f6d994"/>
  <path d="M44 55H376" stroke="#9b9b85"/><text x="43" y="47" fill="{ink}" font-family="monospace" font-size="15">0{n+1}</text>
  <rect x="80" y="77" width="260" height="74" rx="37" fill="#131d22" stroke="#ffffff55" stroke-width="2"/>
  <rect x="162" y="94" width="96" height="40" rx="5" fill="#9ba8a6"/><path d="M162 94H183Q194 114 183 134H162ZM258 94H239Q228 114 239 134H258Z" fill="#443831"/>
  <path d="M194 114H226" stroke="#192126" stroke-dasharray="2 4" stroke-width="6"/>{reels}
  <path d="M74 260L90 215H330L346 260Z" fill="#334147" stroke="#141e21" stroke-width="3"/>
  <g fill="#10191d"><circle cx="117" cy="243" r="10"/><circle cx="303" cy="243" r="10"/><rect x="152" y="228" width="15" height="15" rx="3"/><rect x="253" y="228" width="15" height="15" rx="3"/></g>{screws}</svg><span class="mix-label" aria-hidden="true"><span class="mix-title">{title}</span></span></a>'''
 return f'''<figure class="mixtapes" aria-labelledby="music-heading" data-music data-endpoint="{escape(endpoint)}" data-state="{escape(state)}"><h2 class="music-heading" id="music-heading">Listening</h2>{tapes}<figcaption><button type="button" aria-label="Previous cassette">←</button><div class="mix-now"><p class="mix-status"><span class="mix-dot" aria-hidden="true"></span><span data-music-status aria-live="polite" aria-atomic="true">{escape(status)}</span></p><p class="mix-artist" data-music-artist hidden></p></div><a href="blog-playlist.html">My playlists</a><button type="button" aria-label="Next cassette">→</button></figcaption><div class="music-sr" hidden aria-hidden="true"><a data-music-track tabindex="-1" hidden></a><button type="button" data-music-toggle tabindex="-1" aria-expanded="false" hidden>Full title</button><a data-music-art-link tabindex="-1" hidden><img loading="lazy" data-music-art width="196" height="196" alt="" hidden referrerpolicy="no-referrer" decoding="async"></a></div></figure>'''
