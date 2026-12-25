"""Static portfolio + Markdown blog builder. Run: python3 build.py."""
import hashlib, html, json, re, shutil, tempfile
from pathlib import Path
from datetime import date
from urllib.parse import urlparse
from blog_engine import load_posts
ROOT=Path(__file__).parent
def write_atomic(path, text):
    with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',dir=path.parent,delete=False) as temporary:
        temporary.write(text)
        temporary_path=Path(temporary.name)
    temporary_path.chmod(0o644)
    temporary_path.replace(path)
c=json.loads((ROOT/'content.json').read_text())
posts,warnings=load_posts(ROOT)
def e(value):return html.escape(str(value),quote=True)
SAME_SITE_HOSTS={'a4real.org','www.a4real.org'}
def is_external_web_link(href):
    try:
        parsed=urlparse((href or '').strip())
        host=(parsed.hostname or '').lower().rstrip('.')
    except ValueError:return False
    return parsed.scheme.lower() in {'http','https'} and bool(host) and host not in SAME_SITE_HOSTS
def merged_rel(value):
    tokens=[]
    for token in (value or '').split():
        if token not in tokens:tokens.append(token)
    present={token.lower() for token in tokens}
    for token in ('noopener','noreferrer'):
        if token not in present:tokens.append(token);present.add(token)
    return ' '.join(tokens)
LINK_SCAN=re.compile(r'''<!--.*?-->|<script\b[^>]*>.*?</script\s*>|<style\b[^>]*>.*?</style\s*>|<a\b(?:[^>"']|"[^"]*"|'[^']*')*>''',re.I|re.S)
LINK_ATTR=re.compile(r'''\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?''')
def externalize_links(markup):
    def repl(match):
        raw=match.group(0)
        if raw[:2].lower()!='<a':return raw
        inner=raw[2:-1]
        self_closing=inner.rstrip().endswith('/')
        if self_closing:inner=inner.rstrip()[:-1]
        attrs=[]
        for attribute in LINK_ATTR.finditer(inner):
            name=attribute.group(1).lower()
            value=next((html.unescape(group) for group in attribute.group(2,3,4) if group is not None),None)
            attrs.append((name,value))
        if any(name=='download' for name,_ in attrs):return raw
        href=next((value for name,value in attrs if name=='href'),None)
        if href is None or not is_external_web_link(href):return raw
        existing_rel=' '.join(value or '' for name,value in attrs if name=='rel')
        rewritten=[];rel_added=False
        for name,value in attrs:
            if name=='target':continue
            if name=='rel':
                if rel_added:continue
                rewritten.append(('rel',merged_rel(existing_rel)));rel_added=True;continue
            rewritten.append((name,value))
        if not rel_added:rewritten.append(('rel',merged_rel('')))
        rewritten.append(('target','_blank'))
        parts=['<a']
        for name,value in rewritten:
            parts.append(' '+name if value is None else f' {name}="{e(value)}"')
        parts.append('/>' if self_closing else '>')
        return ''.join(parts)
    return LINK_SCAN.sub(repl,markup)
def local_or_url(value):
    if not value:return None
    if urlparse(value).scheme in {'https','http','mailto'}:return value
    if value.startswith('assets/') and '..' not in value and (ROOT/value).is_file():return value
    if re.fullmatch(r'(?:writing-(?:workbench|off-the-clock)|blog-[a-z0-9-]+|index|projects|blog|resume|about)\.html(?:#[a-z0-9-]+)?',value):return value
    raise ValueError('Unsupported or missing link: '+value)
def a(label,url,cls='text-link'):
    target=local_or_url(url)
    icon='↗' if target.startswith(('https://','http://')) else ''
    mark=f' <span aria-hidden="true">{icon}</span>' if icon else ''
    return f'<a class="{cls}" href="{e(target)}">{e(label)}{mark}</a>'
def version(path):return hashlib.sha256((ROOT/path).read_bytes()).hexdigest()[:12]
# Version both stylesheets and the imported palette, avoiding stale theme caches.
css=ROOT/'styles.css'
stylesheet=css.read_text()
versioned_stylesheet=re.sub(r"@import url\('tokens\.css(?:\?v=[^']*)?'\);",f"@import url('tokens.css?v={version('tokens.css')}');",stylesheet)
if versioned_stylesheet!=stylesheet:write_atomic(css,versioned_stylesheet)
resume=local_or_url(c['resume'])
email=c['email']
if email and ('@' not in email or any(ch in email for ch in '\n\r?')):raise ValueError('Invalid email')

def article_title(value):
    return e(value).replace('OnePlus 12R','OnePlus\u00a012R').replace('Ace 3','Ace\u00a03')

def project_preview(p,home=False):
    if not p.get('preview'):return ''
    def crop(box,alt):
        return f'<svg class="interface-detail" viewBox="{e(box)}" role="img" aria-label="{e(alt)}"><image href="{e(p["preview"])}" width="1280" height="900"/></svg>'
    overview=f'<img src="{e(p["preview"])}" width="1280" height="900" alt="{e(p["previewAlt"])}" loading="lazy" decoding="async">'
    if home:
        box=p.get('homeViewBox') or p.get('detailViewBox')
        alt=p.get('homeAlt') or p.get('detailAlt') or p['previewAlt']
        visual=crop(box,alt) if box else overview
        return f'<figure class="project-preview"><a href="projects.html#{e(p["id"])}" aria-label="More about {e(p["title"])}">{visual}</a></figure>'
    if p.get('previewLayout')=='paired' and p.get('detailViewBox'):
        pair=f'<div class="preview-pair"><div class="preview-overview">{overview}</div><div class="preview-detail">{crop(p["detailViewBox"],p["detailAlt"])}</div></div>'
        return f'<figure class="project-preview project-preview-paired">{pair}<figcaption>{e(p["previewCaption"])}<br>{a("View full interface",p["preview"])}</figcaption></figure>'
    if p.get('detailViewBox'):
        visual=crop(p['detailViewBox'],p['detailAlt'])
        caption=e(p['detailCaption'])
    else:
        visual=overview
        caption=e(p['previewCaption'])
    return f'<figure class="project-preview">{visual}<figcaption>{caption}<br>{a("View full interface",p["preview"])}</figcaption></figure>'

def project_actions(p,home=False):
    links=[]
    if p.get('demoUrl'):links.append(a(p['demoLabel'],p['demoUrl'],'text-link demo-link'))
    if home and links: return '<div class="link-rail project-actions">'+links[0]+'</div>'
    for label,url in [(p.get('linkLabel'),p.get('url')),(p.get('secondaryLabel'),p.get('secondaryUrl'))]:
        if url and url!=p.get('demoUrl'):links.append(a(label,url))
    return '<div class="link-rail project-actions">'+''.join(links)+'</div>'

def project(p,featured=False):
    links=a(p['linkLabel'],p['url']) if p['url'] else ''
    if p.get('secondaryUrl'):links+=a(p['secondaryLabel'],p['secondaryUrl'])
    body=''.join(f'<p>{e(text)}</p>' for text in p.get('body',[]))
    update=f'<details><summary>{e(p["updateLabel"])}</summary><p>{e(p["detail"])}</p></details>' if p.get('updateLabel') else ''
    availability=f'<p class="availability-note">{e(p["availabilityNote"])}</p>' if p.get('availabilityNote') else ''
    if p.get('detailViewBox'):
        body = '<details class="project-details"><summary>How it works</summary>'+body+'</details>'
    diagram=project_preview(p)
    if p.get('detailViewBox'):
        return f'''<article class="case-study case-{e(p['variant'])}" id="{e(p['id'])}"><div class="case-body"><p class="case-meta"><span>{e(p['category'])}</span><span>{e(p['status'])}</span></p><h2>{e(p['title'])}</h2><p class="case-summary">{e(p['summary'])}</p>{project_actions(p)}</div>{diagram}<div class="case-reading"><div class="project-prose">{body}</div>{update}{availability}</div></article>'''
    return f'''<article class="case-study case-{e(p['variant'])}" id="{e(p['id'])}"><div class="case-body"><p class="case-meta"><span>{e(p['category'])}</span><span>{e(p['status'])}</span></p><h2>{e(p['title'])}</h2><p class="case-summary">{e(p['summary'])}</p>{project_actions(p)}<div class="project-prose">{body}</div>{update}{availability}</div>{diagram}</article>'''

def contributions():
    entries=c['contributions']
    return '<div class="contribution-list">'+''.join(f'''<article class="contribution"><div class="contribution-meta"><span class="status">{e(p['status'])}</span><span>{e(p['date'])}</span></div><div><h3>{e(p['title'])}</h3><p class="repo-label">{e(p['repo'])}</p><p>{e(p['summary'])}</p><div class="link-rail">{a('Pull request',p['url'])}{a('Follow-up',p['secondaryUrl']) if p.get('secondaryUrl') else ''}</div></div></article>''' for p in entries)+'</div>'

snapshot = ROOT / 'github-activity.json'
activity = json.loads(snapshot.read_text()) if snapshot.exists() else {}


def activity_row(item, kind):
    repo, ref = item['repo'], item['ref']
    commit = kind == 'commits'
    path = 'commit' if commit else 'pull'
    name = repo.split('/')[1] if commit else repo
    label = ref[:7] if commit else '#' + ref
    stamp = date.fromisoformat(item['date']).strftime('%d %b %Y')
    url = f'https://github.com/{repo}/{path}/{ref}'
    return (f'<li><a href="{e(url)}"><span class="change-byline"><span class="change-meta">{e(name)} '
            f'<span>{e(label)} ↗</span></span>'
            f'<time datetime="{e(item["date"])}">{stamp}</time></span><span class="change-title">{e(item["title"])}</span></a></li>')


def activity_panel(compact=False):
    if not activity:
        return ''
    groups = []
    for key, label in [('commits','Latest commits'), ('open','Open pull requests'), ('merged','Merged pull requests')]:
        items = activity[key]
        if not items or (compact and key == 'merged' and activity['open']):
            continue
        if compact:
            items = items[:1]
            label = {'commits':'From my projects','open':'Open pull request','merged':'Merged pull request'}[key]
        rows = [activity_row(item, key) for item in items]
        extra = ''
        if len(rows) > 3:
            extra = f'<details class="more-prs"><summary>More open pull requests ({len(rows)-3})</summary><ul>{"".join(rows[3:])}</ul></details>'
        groups.append(f'<div class="changes-{key}"><h3>{label}</h3><ul>{"".join(rows[:3])}</ul>{extra}</div>')
    if not groups:
        return ''
    if compact:
        return ('<div class="section-title"><h2>On GitHub</h2>'+a('View all','projects.html#contributions')+'</div><div class="changes">'+''.join(groups)+'</div>')
    account = c['githubActivity']['account']
    link = a('All pull requests', f'https://github.com/search?type=pullrequests&q=is%3Apr+is%3Apublic+author%3A{account}')
    heading = 'Contributions'
    return (f'<div class="section-title"><h2>{heading}</h2><div class="change-links">'
            f'{link}</div></div>'
            f'<div class="changes">{"".join(groups)}</div>')


def post_date(p):
    return f'<time datetime="{e(p["date_iso"])}">{e(p["date"])}</time>' if p['date_iso'] else '<span>Undated</span>'
def post_row(p):
    return f'''<article class="post-row"><div class="post-meta">{post_date(p)}</div><div><h2><a href="blog-{e(p['slug'])}.html">{e(p['title'])}</a></h2><p>{e(p['description'])}</p></div></article>'''

def page_intro(title,intro):
    subtitle = f'<p>{e(intro)}</p>' if intro else ''
    return f'<header class="wrap document-intro"><h1>{e(title)}</h1>{subtitle}</header>'

h=c['home']
music=c.get('music',{})
worker_url=music.get('workerUrl','').rstrip('/')
if worker_url:
    parsed=urlparse(worker_url)
    if parsed.scheme!='https' or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ('','/'):
        raise ValueError('music.workerUrl must be an HTTPS origin without a path or credentials')
music_endpoint=worker_url+'/api/now-playing' if worker_url else ''
hero=f'''<section class="wrap welcome" aria-labelledby="name"><div class="welcome-copy"><h1 id="name">{e(h['greetingLines'][0])}<br><span>{e(h['greetingLines'][1])}</span></h1><p class="welcome-intro">{e(c['intro'])}</p><p class="role">{e(c.get('role','Network Information Security @ PwC'))}</p><div class="lead-actions">{a(h['workLabel'],'projects.html','text-link primary-link')}{a(h['resumeLabel'],resume)}</div></div></section>'''
playlist_note=f'''<aside class="music-card" aria-labelledby="music-heading" data-music data-endpoint="{e(music_endpoint)}" data-state="{'loading' if music_endpoint else 'unavailable'}"><h2 class="music-heading" id="music-heading">Listening</h2><div class="music-cover"><svg class="music-placeholder" viewBox="0 0 160 160" aria-hidden="true"><path d="M27 111V63h22v48m20 21V29h22v103m20-42V70h22v20" fill="currentColor"/><path d="M8 8h144v144H8z" fill="none" stroke="currentColor" stroke-width="1"/></svg><a data-music-art-link hidden aria-label="Find track on Apple Music"><img data-music-art width="196" height="196" alt="" hidden referrerpolicy="no-referrer" decoding="async"></a></div><div class="music-info"><p class="music-status"><span class="music-indicator" aria-hidden="true"></span><span data-music-status aria-live="polite" aria-atomic="true">{'Listening' if music_endpoint else 'Unavailable'}</span></p><h3 class="music-title" id="music-title-text"><a data-music-track hidden></a></h3><button class="music-title-toggle" type="button" data-music-toggle aria-expanded="false" aria-controls="music-title-text" hidden>Full title</button><p class="music-artist" data-music-artist hidden></p></div><a class="music-playlist" href="blog-playlist.html">Playlist</a></aside>'''
project_by_id={p['id']:p for p in c['projects']}
selected=[project_by_id[id] for id in h['selectedIds'] if id in project_by_id]
work_home='<section class="wrap editorial-section home-work"><div class="section-title"><h2>'+e(h['selectedHeading'])+'</h2>'+a('View all','projects.html')+'</div><div class="work-links">'+''.join(f'<article class="work-{e(p["id"])}"><div class="work-copy"><h3><a href="projects.html#{e(p["id"])}">{e(p["title"])}</a></h3><p>{e(p["summary"])}</p>{project_actions(p,home=True)}</div>{project_preview(p,home=True)}</article>' for p in selected)+'</div></section>'

def writing_link(key,label):
    post=next((post for post in posts if post['theme']==key and post['slug']!='playlist'),None)
    if not post:return ''
    return f'<a class="writing-pick" href="blog-{e(post["slug"])}.html"><span>{label}</span><strong>{e(post["title"])}</strong><span aria-hidden="true">→</span></a>'

writing_home='<section class="wrap editorial-section home-writing"><div class="section-title"><h2>'+e(h['writingHeading'])+'</h2>'+a('View all','blog.html')+'</div>'+writing_link('workbench','At the workbench')+writing_link('off-the-clock','Off the clock')+'</section>'
recent = activity_panel(compact=True)
github_home = f'<section class="wrap editorial-section github-home">{recent}</section>' if recent else ''
home='<div class="home-opening">'+hero+work_home+playlist_note+'</div>'+github_home+writing_home

project_page=page_intro('Projects','')+'<nav class="wrap project-jumps" aria-label="On this page"><a href="#work">Work</a><a href="#small-tools">Tools</a><a href="#contributions">Open source</a></nav><section class="wrap project-stories" id="work" aria-label="Selected projects">'+''.join(project(p) for p in c['projects'])+'</section><section class="wrap editorial-section other-work" id="small-tools"><div class="section-title"><h2>Tools</h2></div>'+''.join(f'<article id="{e(p["id"])}"><h3>{e(p["title"])}</h3><p>{e(p["text"])}</p>{a(p["label"],p["url"])}</article>' for p in c['otherWork'] if p['id'] in ['arch','fuelish'])+'</section><section class="wrap editorial-section" id="contributions">' + (activity_panel() or '<h2>Contributions</h2>') + '<details class="linux-heading"><summary>Linux hardware support</summary>'+contributions()+'</details></section>'

writing_themes=[('workbench','At the workbench','Guides, tools, and project notes.'),('off-the-clock','Off the clock','Music and personal writing.')]
def theme_posts(key):return [p for p in posts if p['theme']==key]
def theme_url(key):return 'writing-'+key+'.html'
blog_page=page_intro(c['blog']['heading'],c['blog']['intro'])+'<div class="wrap writing-columns writing-overview">'+''.join(f'<section class="theme-section" id="{key}" aria-labelledby="{key}-heading"><header class="theme-heading"><h2 id="{key}-heading"><a href="{theme_url(key)}">{e(label)}</a></h2></header>'+(''.join(post_row(p) for p in theme_posts(key)[:3]) or '<p class="theme-empty">No posts here yet.</p>')+(a('All '+str(len(theme_posts(key)))+' posts',theme_url(key),'text-link theme-all') if len(theme_posts(key))>1 else '')+'</section>' for key,label,description in writing_themes)+'</div>'


resume_sections=[]
for section in c['resumeSections']:
    items=[]
    for item in section['items']:
        items.append(f'<div class="resume-entry"><h3>{e(item["title"])}</h3>'+(f'<p class="resume-date">{e(item["date"])}</p>' if item['date'] else '')+(f'<p class="resume-org">{e(item["organization"])}</p>' if item['organization'] else '')+''.join(f'<p>{e(text)}</p>' for text in item['paragraphs'])+(f'<div class="resume-source">{a("Source repository",item["url"])}</div>' if item.get('url') else '')+'</div>')
    if section['title'] in {'Technical skills','Soft skills','Research & projects','Open source & leadership'}:
        resume_sections.append(f'<details class="resume-section resume-fold"><summary>{e(section["title"])}</summary>{"".join(items)}</details>')
        continue
    resume_sections.append(f'<section class="resume-section"><h2>{e(section["title"])}</h2>'+''.join(items)+'</section>')
resume_page=page_intro('Resume','')+f'<section class="wrap resume-layout"><aside><h2>{e(c["name"])}</h2><p>{e(c["institution"])}</p><div class="resume-contact">{a("Download resume PDF",resume)}<div class="resume-emails">{"".join(a(address,"mailto:"+address) for address in c.get("resumeEmails",[email]))}</div>'+''.join(a(p['label'],p['url']) for p in c['profileLinks'])+'</div></aside><div>'+(f'<p class="resume-profile">{e(c["resumeProfile"])}</p>' if c.get('resumeProfile') else '')+''.join(resume_sections)+'</div></section>'
about_links=c['about'].get('links',[])
about_aside=('<aside class="about-links" aria-label="Related notes"><nav>'+''.join(a(link['label'],link['url']) for link in about_links)+'</nav></aside>') if about_links else ''
about_page=page_intro(c['about']['heading'],c['about']['intro'])+'<section class="wrap about-letter" aria-label="About me"><div class="about-prose">'+''.join(f'<p>{e(text)}</p>' for text in c['about']['paragraphs'])+'</div>'+about_aside+'</section>'

pages={'index.html':('Home',home,c['description']),'projects.html':('Projects',project_page,'Selected security research, Android maintenance, and verified upstream contributions.'),'blog.html':('Writing',blog_page,c['blog']['intro']),'resume.html':('Resume',resume_page,'Education, internships, research, and certifications of Aryaman Srivastava.'),'about.html':('About',about_page,c['about']['intro'])}
for key,label,description in writing_themes:
    category=page_intro(label,description)+'<div class="wrap category-back">'+a('All writing','blog.html')+'</div><section class="wrap writing-index" aria-label="'+e(label)+'">'+(''.join(post_row(p) for p in theme_posts(key)) or '<p>No notes here yet.</p>')+'</section>'
    pages[theme_url(key)]=(label,category,description)
for post in posts:
    hero_image=''
    if post['hero']:
        img=post['hero'];hero_image=f'<figure class="article-hero"><img src="{e(img["src"])}" width="{img["width"]}" height="{img["height"]}" alt="{e(img["alt"])}"></figure>'
    article=f'''<header class="wrap article-header">{a('All writing','blog.html')}<p class="article-meta">{post_date(post)}<span>{post['minutes']} min read</span><span>{e(' / '.join(post['tags']))}</span></p><h1>{article_title(post['title'])}</h1><p class="article-description">{e(post['description'])}</p><p class="article-author">By {e(c['name'])}</p></header>{hero_image}<div class="wrap article-layout"><article class="article-prose">{post['html']}<div class="article-end">{a('Back to all writing','blog.html')}</div></article></div>'''
    pages[f'blog-{post["slug"]}.html']=(post['title'],article,post['description'])

out=ROOT/'dist';out.mkdir(exist_ok=True)
previous_manifest=ROOT/'build-manifest.json'
if previous_manifest.exists():
    previous_pages=json.loads(previous_manifest.read_text()).get('pages',[])
    for stale in set(previous_pages)-set(pages):
        if re.fullmatch(r'blog-[a-z0-9-]+\.html',stale):
            for directory in (ROOT,out):(directory/stale).unlink(missing_ok=True)

# Retired generated pages must not remain accessible after publishing is disabled.
for retired in c.get('retiredPages',[]):
    if not re.fullmatch(r'[a-z][a-z0-9-]*\.html',retired) or retired in pages:
        raise ValueError('Invalid retired page: '+retired)
    for directory in (ROOT,out):
        (directory/retired).unlink(missing_ok=True)

for filename,(label,body,description) in pages.items():
    title=c['title'] if filename=='index.html' else f'{label} — {c["name"]}'
    canonical=''
    if c.get('siteUrl'):
        url=local_or_url(c['siteUrl']).rstrip('/')+'/'+('' if filename=='index.html' else filename)
        canonical=f'<link rel="canonical" href="{e(url)}"><meta property="og:url" content="{e(url)}">'
    preview=(c['siteUrl'].rstrip('/')+'/' if c.get('siteUrl') else '')+'assets/social-preview.png'
    nav=''.join(f'<a href="{href}"'+(' aria-current="page"' if href==filename or (href=='blog.html' and (filename.startswith('blog-') or filename.startswith('writing-'))) else '')+f'>{text}</a>' for href,text in [('index.html','Home'),('projects.html','Projects'),('blog.html','Writing'),('about.html','About'),('resume.html','Resume')])
    display_font='plex-400'
    music_assets=(f'<link rel="stylesheet" href="assets/music.css?v={version("assets/music.css")}"><link rel="preconnect" href="{e(worker_url)}"><script type="module" data-source="assets/music.js">{(Path("assets/music.js")).read_text()}</script>' if filename=='index.html' else '')
    page=f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{e(title)}</title><meta name="description" content="{e(description)}"><meta name="theme-color" content="#141616"><meta property="og:type" content="{'article' if filename.startswith('blog-') else 'website'}"><meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(description)}"><meta property="og:image" content="{e(preview)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Aryaman Srivastava — Systems &amp; Security"><meta name="twitter:card" content="summary_large_image">{canonical}<link rel="icon" href="assets/favicon.svg?v={version('assets/favicon.svg')}" type="image/svg+xml"><link rel="preload" href="assets/fonts/{display_font}.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="styles.css?v={version('styles.css')}"><link rel="stylesheet" href="editorial.css?v={version('editorial.css')}"><link rel="stylesheet" href="fonts.css?v={version('fonts.css')}">{music_assets}</head><body id="top"><a class="skip" href="#main">Skip to content</a><header class="wrap masthead"><a class="author-mark" href="index.html">Aryaman Srivastava<span aria-hidden="true">.</span></a><nav aria-label="Main navigation">{nav}</nav></header><main id="main" tabindex="-1">{body}</main><footer class="wrap site-footer"><div class="footer-contact"><h2>{e(c['contactHeading'])}</h2>{a(email,'mailto:'+email,'footer-email')}<div class="link-rail">{''.join(a(p['label'],p['url']) for p in c['profileLinks'])}</div></div><div class="footer-bottom"><span>{e(c['name'])}<br><span class="footer-note">MSc Cyber Security · NTU Singapore</span></span><a href="#top">Back to top ↑</a></div></footer></body></html>'''
    page=externalize_links(page)
    write_atomic(ROOT/filename,page);write_atomic(out/filename,page)
for path in ['styles.css','tokens.css','editorial.css','fonts.css']:shutil.copy2(ROOT/path,out/path)
shutil.copytree(ROOT/'assets',out/'assets',dirs_exist_ok=True)
manifest={'pages':list(pages),'posts':[{'slug':p['slug'],'source':p['source'],'title':p['title']} for p in posts],'warnings':warnings}
write_atomic(ROOT/'build-manifest.json',json.dumps(manifest,indent=2)+'\n')
print(f'Built {len(pages)} static pages, including {len(posts)} Markdown posts.')
for warning in warnings:print('NOTE:',warning)
