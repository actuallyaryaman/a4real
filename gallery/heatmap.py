import os
from bs4 import BeautifulSoup
from datetime import date,timedelta
import json, time, subprocess
from pathlib import Path
cache=Path(__file__).with_name('days.json')
def parse(raw):
    doc=BeautifulSoup(raw,'html.parser')
    tips={el.get('for'):el.get_text(strip=True).split()[0] for el in doc.select('tool-tip[for]') if el.get_text(strip=True)}
    days={}
    for el in doc.select('td[data-date][data-level]'):
        day=date.fromisoformat(el['data-date'])
        value=tips[el['id']]
        days[day.isoformat()]=[0 if value=='No' else int(value.replace(',','')), int(el['data-level'])]
    days=dict(sorted(days.items()))
    if not 365<=len(days)<=371 or sum(n for n,_ in days.values())!=int(doc.h2.get_text(strip=True).split()[0].replace(',','')):
        raise ValueError('Incomplete calendar')
    return days
def refresh():
    data=subprocess.check_output(['curl','-fsSL','--max-time','15','--max-filesize','2000000','https://github.com/users/actuallyaryaman/contributions'])
    days=parse(data)
    tmp=cache.with_suffix(".tmp")
    tmp.write_text(json.dumps(days))
    tmp.replace(cache)
    return days
if __name__=='__main__':refresh()

def render():
    if os.getenv('GITHUB_ACTIONS') or not cache.exists() or time.time()-cache.stat().st_mtime>21600:
        try:
            refresh()
        except (ValueError, KeyError, AttributeError, OSError, subprocess.SubprocessError):
            if not cache.exists():return ''
            print("Using last successful GitHub calendar")
    days=json.loads(cache.read_text())
    total=sum(n for n,_ in days.values())
    labels=[]
    cells=[]
    for i,(key,(count,level)) in enumerate(days.items()):
        day=date.fromisoformat(key)
        if day.day==1 and i<len(days)-22:
            labels.append(f'<span style="grid-column:{i//7+1}/span 3">{day:%b}</span>')
        label=f'{day:%d %b %Y} · {count} contribution{"s" if count!=1 else ""}'
        cells.append(f'<i class="heat-{level}" data-label="{label}"></i>')
    return f'''<div class="calendar"><div class="cal-head"><a href="https://github.com/actuallyaryaman">{total:,} contributions in the last year ↗</a></div>
    <div class="cal-scroll" role="group" aria-label="Contribution calendar. Use arrow keys to explore days." tabindex="0"><div class="cal-inner" style="--weeks:{(len(days)+6)//7}"><div class="months">{''.join(labels)}</div><div class="days" aria-hidden="true">{''.join(cells)}</div></div></div>
    <div class="cal-foot"><output aria-live="polite"></output><div class="scale" aria-hidden="true">Less {''.join(f'<i class="heat-{n}"></i>' for n in range(5))} More</div></div></div>'''
