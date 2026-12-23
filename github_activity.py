"""Refresh the static portfolio snapshot. No API access during normal builds."""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
SNAPSHOT = ROOT / 'github-activity.json'
REPO = r'[A-Za-z0-9-]+/[A-Za-z0-9_.-]+'


def search(kind, query, sort):
    result = subprocess.run(
        ['gh', 'api', '-X', 'GET', 'search/' + kind, '-f', 'q=' + query,
         '-f', 'sort=' + sort, '-f', 'order=desc', '-f', 'per_page=100'],
        capture_output=True, timeout=30, check=True)
    data = json.loads(result.stdout)
    if data.get('incomplete_results') is not False:
        raise ValueError('Incomplete GitHub search')
    return data['items']


def subject(text):
    first = text.strip().split('\n')[0]
    return ' '.join(first.split())


def select(rows, limit, per_repo):
    chosen, counts = [], {}
    for row in sorted(rows, key=lambda item: item['date'], reverse=True):
        repo = row['repo'].lower()
        if counts.get(repo, 0) >= per_repo or row in chosen:
            continue
        chosen.append(row)
        counts[repo] = counts.get(repo, 0) + 1
        if len(chosen) == limit:
            break
    return chosen


def collect(config, today, fetch=search):
    account = config['account'].lower()
    if not re.fullmatch('[a-z0-9-]+', account):
        raise ValueError('Invalid GitHub login')
    excluded = {name.lower() for name in config['exclude']}
    base = f'author:{account} is:public'
    since = (today - timedelta(days=180)).isoformat()
    result = {'checked': today.isoformat()}
    for key, qualifier in [('open', 'is:open'), ('merged', 'is:merged merged:>=' + since)]:
        rows = []
        for item in fetch('issues', f'{base} is:pr draft:false {qualifier}', 'updated'):
            match = re.fullmatch(r'https://github.com/(' + REPO + r')/pull/([1-9][0-9]*)', item['html_url'])
            if not match or item.get('draft') is not False or item['user']['login'].lower() != account:
                continue
            repo, number = match.groups()
            if repo.lower() in excluded or repo.split('/')[0].lower() == account:
                continue
            merged = item['pull_request'].get('merged_at')
            if key == 'open' and (merged or item['state'] != 'open'):
                continue
            if key == 'merged' and (not merged or merged[:10] < since):
                continue
            rows.append(dict(repo=repo, ref=number, title=subject(item['title']),
                             date=(merged or item['updated_at'])[:10]))
        if key == 'open':
            # Give different repositories priority, then fill unused slots.
            preferred = select(rows, 6, 2)
            remaining = [row for row in rows if row not in preferred]
            result[key] = preferred + select(remaining, 6, 6)[:6-len(preferred)]
        else:
            result[key] = select(rows, 3, 1)

    rows = []
    for item in fetch('commits', f'{base} user:{account} merge:false author-date:>={since}', 'author-date'):
        repo = item['repository']
        name = repo['full_name']
        if (repo.get('private') is not False or repo.get('fork') is not False
                or not re.fullmatch(REPO, name) or name.lower() in excluded
                or name.split('/')[0].lower() != account
                or (item.get('author') or {}).get('login', '').lower() != account
                or len(item['parents']) > 1 or not re.fullmatch('[0-9a-f]{40}', item['sha'])):
            continue
        commit = item['commit']
        title = subject(commit['message'])
        if title:
            rows.append(dict(repo=name, ref=item['sha'], title=title, date=commit['author']['date'][:10]))
    result['commits'] = select(rows, 3, 1)
    return result


def refresh(config, path=SNAPSHOT, fetch=search):
    data = collect(config, datetime.now(timezone.utc).date(), fetch)
    with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False) as file:
        json.dump(data, file, indent=2, ensure_ascii=False)
        file.write('\n')
    Path(file.name).replace(path)
    print('GitHub snapshot:', *(f'{k}: {len(data[k])}' for k in ('open','merged','commits')))


if __name__ == '__main__':
    refresh(json.loads((ROOT/'content.json').read_text())['githubActivity'])
