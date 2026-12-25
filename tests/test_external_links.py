"""External links open in a new tab without changing local or download links."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from urllib.parse import urlsplit
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
SAME_SITE = {'a4real.org', 'www.a4real.org'}


def is_external_web(href):
    parts = urlsplit((href or '').strip())
    host = (parts.hostname or '').lower().rstrip('.')
    return parts.scheme.lower() in {'http', 'https'} and bool(host) and host not in SAME_SITE


class ExternalLinkTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        root = Path(cls.temp.name)
        for name in ['build.py', 'blog_engine.py', 'content.json', 'styles.css',
                     'tokens.css', 'editorial.css', 'fonts.css', 'github-activity.json']:
            shutil.copy2(ROOT / name, root / name)
        shutil.copytree(ROOT / 'assets', root / 'assets')
        shutil.copytree(ROOT / 'references' / 'blog', root / 'references' / 'blog')
        gallery = root / 'gallery'
        gallery.mkdir()
        for name in ['render.py', 'cassette.py', 'heatmap.py', 'days.json']:
            shutil.copy2(ROOT / 'gallery' / name, gallery / name)
        shutil.copytree(ROOT / 'gallery' / 'static', gallery / 'static')
        os.utime(gallery / 'days.json', None)
        notes = root / 'references' / 'blog' / 'notes'
        notes.mkdir(parents=True)
        (notes / 'external-links.md').write_text(
            '# External links\n\n'
            '[External](https://example.com/a?x=1&y=2) and [HTTP](http://example.org/b).\n\n'
            '[Same apex](https://a4real.org/projects.html) '
            '[Same www](https://www.a4real.org/about.html) '
            '[Relative](blog.html) [Hash](#section) [Mail](mailto:test@example.com)\n\n'
            '## Section\n'
        )
        result = subprocess.run([sys.executable, 'build.py'], cwd=root, capture_output=True, text=True)
        if result.returncode:
            raise AssertionError(result.stderr or result.stdout)
        # Exercise the gallery postprocessor with pre-existing rel and download anchors.
        about = root / 'dist' / 'about.html'
        soup = BeautifulSoup(about.read_text(), 'html.parser')
        soup.select_one('main').append(BeautifulSoup(
            '<a id="existing-rel" href="https://example.net/rel" rel="nofollow">Rel</a>'
            '<a id="existing-rel-partial" href="https://example.net/partial" rel="noopener external">Partial</a>'
            '<a id="download-link" href="https://example.net/file.pdf" download rel="nofollow">Download</a>'
            '<a id="same-site" href="https://www.a4real.org/x">Same site</a>'
            '<a id="hash-link" href="#main">Hash</a>'
            '<a id="mail-link" href="mailto:test@example.com">Mail</a>'
            '<a id="relative-link" href="projects.html">Relative</a>',
            'html.parser'
        ))
        about.write_text(str(soup))
        result = subprocess.run([sys.executable, 'gallery/render.py'], cwd=root, capture_output=True, text=True)
        if result.returncode:
            raise AssertionError(result.stderr or result.stdout)
        cls.root = root
        cls.dist = root / 'dist'

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def soup(self, name):
        return BeautifulSoup((self.dist / name).read_text(), 'html.parser')

    def assert_external(self, anchor):
        self.assertEqual(anchor.get('target'), '_blank', str(anchor))
        rel = anchor.get('rel') or []
        if isinstance(rel, str):
            rel = rel.split()
        self.assertIn('noopener', rel, str(anchor))
        self.assertIn('noreferrer', rel, str(anchor))

    def assert_unchanged(self, anchor):
        self.assertFalse(anchor.has_attr('target'), str(anchor))
        self.assertIsNone(anchor.get('rel'), str(anchor))

    def test_markdown_article_links(self):
        page = self.soup('blog-external-links.html')
        by_href = {a.get('href'): a for a in page.select('.article-prose a[href]')}
        self.assert_external(by_href['https://example.com/a?x=1&y=2'])
        self.assert_external(by_href['http://example.org/b'])
        for href in ['https://a4real.org/projects.html', 'https://www.a4real.org/about.html',
                     'blog.html', '#section', 'mailto:test@example.com']:
            self.assert_unchanged(by_href[href])

    def test_resume_and_github_activity_links(self):
        resume = self.soup('resume.html')
        self.assert_external(resume.select_one('a[href="https://www.linkedin.com/in/actuallyaryaman"]'))
        self.assert_external(resume.select_one('a[href="https://github.com/actuallyaryaman"]'))
        self.assert_unchanged(resume.select_one('a[href="assets/aryaman-srivastava-resume.pdf"]'))
        self.assert_unchanged(resume.select_one('a[href="mailto:mail@a4real.org"]'))
        home = self.soup('index.html')
        github_rows = home.select('.pane a.row')
        self.assertTrue(github_rows)
        external_rows = [a for a in github_rows if is_external_web(a.get('href'))]
        self.assertTrue(external_rows)
        for anchor in external_rows:
            self.assert_external(anchor)
        calendar = home.select_one('.cal-head a')
        self.assertIsNotNone(calendar)
        self.assert_external(calendar)
        self.assert_unchanged(home.select_one('.segments a[href="projects.html"]'))

    def test_gallery_postprocessor_preserves_existing_rel_and_exemptions(self):
        page = self.soup('about.html')
        existing = page.select_one('#existing-rel')
        self.assert_external(existing)
        self.assertEqual(existing.get('rel'), ['nofollow', 'noopener', 'noreferrer'])
        partial = page.select_one('#existing-rel-partial')
        self.assert_external(partial)
        self.assertEqual(partial.get('rel'), ['noopener', 'external', 'noreferrer'])
        download = page.select_one('#download-link')
        self.assertFalse(download.has_attr('target'), str(download))
        self.assertTrue(download.has_attr('download'))
        self.assertEqual(download.get('rel'), ['nofollow'])
        for selector in ['#same-site', '#hash-link', '#mail-link', '#relative-link']:
            self.assert_unchanged(page.select_one(selector))

    def test_all_dist_external_anchors_have_safe_new_tab_attributes(self):
        checked = 0
        for path in sorted(self.dist.glob('*.html')):
            soup = BeautifulSoup(path.read_text(), 'html.parser')
            for anchor in soup.select('a[href]'):
                if not is_external_web(anchor.get('href')) or anchor.has_attr('download'):
                    continue
                checked += 1
                with self.subTest(page=path.name, href=anchor.get('href')):
                    self.assert_external(anchor)
        self.assertGreater(checked, 50)

    def test_dynamic_apple_links_apply_target_and_merge_rel(self):
        music = (ROOT / 'assets' / 'music.js').read_text()
        self.assertIn("link.target='_blank'", music)
        self.assertIn("link.setAttribute('rel',tokens.join(' '))", music)
        self.assertIn("link.getAttribute('rel')", music)
        cassette = (ROOT / 'gallery' / 'static' / 'cassette.js').read_text()
        self.assertIn("song.target='_blank'", cassette)
        self.assertIn("song.setAttribute('rel',tokens.join(' '))", cassette)
        self.assertIn("song.getAttribute('rel')", cassette)


if __name__ == '__main__':
    unittest.main()
