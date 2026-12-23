# Publishing on a4real.org

Run `python3 build.py && python3 gallery/render.py` from the repository root and serve `dist/` for the production design. The gallery pass transforms freshly built pages in place. GitHub Actions refreshes the contribution calendar on each build and falls back to `gallery/days.json` if GitHub is unavailable.

Repository: https://github.com/actuallyaryaman/a4real

## One-time setup

1. Publish the changes including `.github/workflows/pages.yml` and `github-activity.json` to `main`. The old branch-based site remains usable from the checked-in HTML.
2. In Settings → Pages → Build and deployment, set Source to **GitHub Actions**. Keep the existing custom domain and DNS.
3. Under Actions → Publish portfolio, run the workflow on main if it hasn't already succeeded. Verify the dates and links on Home and Projects → Contributions. Only `dist/` is deployed. No personal access token or webhook is needed.

## Automatic updates

Push Markdown to `references/blog/workbench/` or `references/blog/off-the-clock/` on main. Pages rebuilds on push, manual runs and every six hours at 00:23, 06:23, 12:23 and 18:23 UTC. GitHub can delay scheduled runs or disable them after 60 days without repository activity. Re-enable under Actions if needed.

The build uses the runner's GitHub CLI and built-in token to query public GitHub search. It reads up to 100 results per query. It shows up to six open non-draft PRs (two per repository first, then additional PRs to fill unused slots), three merges and three authored, non-merge commits in your own non-fork repositories (one per repository each). Merges and commits use a 180-day window. Commit search covers indexed default branches. PR dates show latest update or merge. Work on private branches or unpublished local projects isn't collected. Public titles and commit subjects can appear automatically. Exclude any repository by adding its full owner/name to `githubActivity.exclude` in `content.json`.

Local builds use the checked-in dated snapshot. To refresh it, run `python3 github_activity.py` with an authenticated GitHub CLI, then `python3 build.py`. Scheduled runs refresh only the deployed artifact, never commit to Git. If a search fails or is incomplete the workflow stops before deployment, leaving the previous site up. The next scheduled run tries again.

## DNS at your domain provider

For `a4real.org`, set these four A records (host/name `@`):

| Type | Name | Value |
| --- | --- | --- |
| A | @ | 185.199.108.153 |
| A | @ | 185.199.109.153 |
| A | @ | 185.199.110.153 |
| A | @ | 185.199.111.153 |
| CNAME | www | actuallyaryaman.github.io |

Replace conflicting web records for these exact names. Preserve MX/TXT mail records and the separate records for `zk`, `trace`, and `trace2`. If your provider offers proxying, use DNS-only while GitHub verifies the domain and issues its certificate. Once the domain check succeeds, enable **Enforce HTTPS** in Pages settings. DNS and certificate issuance may take time.

Official instructions:
- https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages
- https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site
