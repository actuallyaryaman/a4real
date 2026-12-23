import json
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

from github_activity import collect, refresh

CONFIG = {'account':'dev', 'exclude':['dev/Skip']}
TODAY = date(2026,12,22)


def pr(n, repo='upstream/app', merged=False, **fields):
    return dict(html_url=f'https://github.com/{repo}/pull/{n}', user={'login':'dev'},
                draft=False, state='closed' if merged else 'open', title='A change',
                updated_at='2026-12-21', pull_request={'merged_at':'2026-12-22' if merged else None}) | fields


def commit(name, day=1, **flags):
    return dict(repository=dict(full_name=name, private=False, fork=False) | flags,
                sha='a'*40, parents=[{}], author={'login':'dev'},
                commit=dict(message='Fix login\n\nNot for display',author={'date':f'2026-12-{day:02}'}))


class ActivityTests(unittest.TestCase):
    def test_status_and_repo_limits(self):
        def fetch(kind, query, sort):
            self.assertIn('is:public', query)
            if kind == 'commits':
                return []
            if 'is:merged' in query:
                return [pr(2,merged=True),pr(4,state='closed')]
            return [pr(1),pr(2,merged=True),pr(3,draft=True),pr(4,state='closed'),
                    pr(5,'dev/own'),pr(6,user={'login':'other'}),pr(7),pr(8),
                    pr(10,'another/app'),pr(9,html_url='https://example.org/a/b/pull/9')]
        data = collect(CONFIG, TODAY, fetch)
        self.assertEqual([r['ref'] for r in data['open']], ['1','7','10','8'])
        self.assertEqual([r['ref'] for r in data['merged']], ['2'])

    def test_only_latest_owned_public_commit_per_project(self):
        items = [commit('dev/one'),commit('dev/one',3),commit('dev/two',2),
                 commit('dev/hidden',private=True),commit('dev/skip'),
                 commit('dev/fork',fork=True),commit('other/project'),
                 commit('dev/other') | {'author':None},commit('dev/merge') | {'parents':[{},{}]}]
        data = collect(CONFIG,TODAY,lambda k,*_: items if k=='commits' else [])
        self.assertEqual([r['repo'] for r in data['commits']], ['dev/one','dev/two'])
        self.assertEqual(data['commits'][0]['date'], '2026-12-03')
        self.assertNotIn('Not for display',json.dumps(data))

    def test_failed_refresh_preserves_snapshot(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/'snapshot.json'
            path.write_text('previous')
            with patch('github_activity.subprocess.run') as run:
                run.return_value.stdout = '{"incomplete_results":true,"items":[]}'
                with self.assertRaises(ValueError):
                    refresh(CONFIG,path)
            self.assertEqual(path.read_text(),'previous')

    def test_empty_is_valid(self):
        data = collect(CONFIG,TODAY,lambda *_: [])
        self.assertEqual(data, dict(checked=TODAY.isoformat(),open=[],merged=[],commits=[]))
