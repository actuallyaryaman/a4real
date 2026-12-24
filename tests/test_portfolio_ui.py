"""Checks for writing layout, gallery navigation and Home/About copy."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]


class PortfolioUITests(unittest.TestCase):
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
        # Keep the copied calendar fresh so rendering never invokes curl.
        os.utime(gallery / 'days.json', None)
        for command in ([sys.executable, 'build.py'], [sys.executable, 'gallery/render.py']):
            result = subprocess.run(command, cwd=root, capture_output=True, text=True)
            if result.returncode:
                raise AssertionError(result.stderr or result.stdout)
        cls.root = root
        cls.dist = root / 'dist'
        cls.content = json.loads((root / 'content.json').read_text())

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def soup(self, name):
        return BeautifulSoup((self.dist / name).read_text(), 'html.parser')

    def test_writing_has_no_toc_and_keeps_heading_anchors(self):
        for page in self.dist.glob('blog-*.html'):
            text = page.read_text()
            self.assertNotIn('In this article', text, page.name)
            self.assertNotIn('article-index', text, page.name)
        instructions = (self.dist / 'blog-instructions.html').read_text()
        self.assertIn('<h2 id="prerequisites">', instructions)
        self.assertIn('<h2 id="clean-flash">', instructions)
        editorial = (ROOT / 'editorial.css').read_text()
        self.assertNotIn('article-index', editorial)
        self.assertNotIn('article-no-index', editorial)
        self.assertIn('.article-layout{display:grid;grid-template-columns:minmax(0,700px);justify-content:center;gap:0;', editorial)

    def test_slidable_header_keeps_home_and_handwritten_brand(self):
        expected = {
            'index.html': 'Home', 'projects.html': 'Projects', 'blog.html': 'Writing',
            'writing-workbench.html': 'Writing', 'writing-off-the-clock.html': 'Writing',
            'about.html': 'About', 'resume.html': 'Resume',
        }
        pages = list(self.dist.glob('*.html'))
        self.assertTrue(pages)
        for page in pages:
            with self.subTest(page=page.name):
                soup = BeautifulSoup(page.read_text(), 'html.parser')
                brand = soup.select_one('.masthead > a.brand[href="index.html"]')
                self.assertIsNotNone(brand)
                self.assertTrue(brand.select_one('svg'))
                self.assertIn('home', brand.get('aria-label', '').lower())
                nav = soup.select_one('.masthead nav')
                home = nav.select_one('a[href="index.html"]')
                self.assertIsNotNone(home)
                self.assertEqual(home.get_text(strip=True), 'Home')
                self.assertIsNotNone(nav.select_one('a.open-source[href="projects.html#contributions"]'))
                current = nav.select('a[aria-current="page"]')
                self.assertEqual(len(current), 1)
                if page.name.startswith('blog-'):
                    wanted = 'Writing'
                else:
                    wanted = expected[page.name]
                self.assertEqual(current[0].get_text(strip=True), wanted)
        projects = self.soup('projects.html')
        jump = projects.select_one('.project-jumps a[href="#contributions"]')
        self.assertIsNotNone(jump)
        self.assertEqual(jump.get_text(strip=True), 'Open source')

    def test_slider_current_page_mapping_handles_root_writing_and_open_source(self):
        script = (ROOT / 'gallery' / 'static' / 'gallery.js').read_text()
        self.assertIn("if (!path || path.endsWith('/')) return 'index.html'", script)
        self.assertIn("if (/^(?:blog-[a-z0-9-]+|writing-[a-z0-9-]+)\\.html$/i.test(file)) return 'blog.html'", script)
        self.assertIn('const openActive = atContributions && isVisibleLink(openSource)', script)
        self.assertIn('const activeLink = state => visibleLinks(state).find(hasCurrent) || null', script)

    def test_home_and_about_copy_is_specific_and_grounded(self):
        home = self.soup('index.html')
        role = home.select_one('.welcome-art .role')
        self.assertIsNotNone(role)
        self.assertEqual(role.get_text(strip=True), 'Network Information Security @ PwC')
        intro = home.select_one('.welcome-art > div > p')
        self.assertEqual(intro.get_text(strip=True), self.content['intro'])
        about = self.soup('about.html')
        paragraphs = [p.get_text(strip=True) for p in about.select('.about-prose p')]
        self.assertEqual(paragraphs, self.content['about']['paragraphs'])
        about_text = '\n'.join(paragraphs)
        for detail in ['NTU Singapore', 'cloud infrastructure', 'open-source software', 'AI agents', 'films']:
            self.assertIn(detail, about_text)
        for stale in ['banks and asset managers', 'maintaining Android ROMs', 'detour into philosophy']:
            self.assertNotIn(stale, about_text + intro.get_text())
            self.assertNotIn(stale, (ROOT / 'content.json').read_text())

    def test_mobile_header_keeps_five_primary_targets(self):
        css = (ROOT / 'gallery' / 'static' / 'gallery.css').read_text()
        self.assertIn('.masthead nav > a.open-source{display:none}', css)
        self.assertIn('min-height:44px', css)
        self.assertIn('font-size:clamp(13px,4vw,14px)', css)


if __name__ == '__main__':
    unittest.main()
