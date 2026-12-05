# michaelchapman.github.io

Source for [michaelchapman.me](https://michaelchapman.me), built with Jekyll
and deployed to GitHub Pages by a GitHub Actions workflow.

## Structure

For now the site is a home page and six standalone pages, served as-is with no theme layout:

- `index.html` — the home page at `/`, a shelf of boxed-game covers (inline SVG) linking to the six below
- `timecat/index.html` — the TimeCat game, at `/timecat/` (open `/timecat/#test` to replay every room's stored solution)
  (each of these three has its `icon.svg`, `apple-touch-icon.png` and `preview.jpg` link-preview image beside it)
- `top-banana/index.html` — the Top Banana game, at `/top-banana/`
- `kings-line/index.html` — The King's Line (monarch ancestry), at `/kings-line/`
- `brasshaven/index.html` — Brasshaven, a steampunk harbour town builder, at `/brasshaven/`
  (with its icons, web app manifest, `preview.jpg` link-preview image and its copy of three.js 0.160 beside it)
- `drone-season/index.html` — Drone Season, a real-time strategy game of drone war, at `/drone-season/`
  (built in milestones; its box is the fifth on the home page shelf). Its icons, manifest and
  `preview.jpg` sit beside it, and its source, build and tests are in `_tools/drone-season/`
- `shoal/index.html` — Shoal, a daily 4×4 word puzzle where found words free tropical fish, at `/shoal/`.
  Its icons, manifest and `preview.jpg` sit beside it, and its source, word tools, box art and tests are in `_tools/shoal/`

Other files:

- `_config.yml` — site settings (Jekyll copies the pages unchanged and adds `sitemap.xml` and `robots.txt`)
- `favicon.ico` — the tab icon browsers request automatically; `preview.jpg` is the home page's link-preview image
- `404.html` — the page GitHub Pages shows for any address that doesn't exist, with a link back to the shelf
- `assets/fonts/` — the web fonts every page uses, served from the site rather than Google Fonts
  (Shoal embeds its own). Built by `_tools/fonts/build.py` from the @fontsource packages; to add a family
  or weight, add it to `FACES` there, then `cd _tools/fonts && npm install && python3 build.py`
- `_tools/offline/build.py` — writes `shoal/sw.js` and `brasshaven/sw.js`, the service workers that let those
  two games play offline after one visit. Rerun it if a game gains a file to load: `python3 _tools/offline/build.py`
- `_tools/previews/render.cjs` — renders `preview.jpg` and `apple-touch-icon.png` for the home page, TimeCat,
  Top Banana and The King's Line (their `icon.svg` files are hand-drawn). Rerun it after changing a box cover
  on the shelf: `node _tools/previews/render.cjs`
- `.github/workflows/` — build/deploy (`pages.yml`) and link checking (`links.yml`)
- `.github/dependabot.yml` — monthly update PRs for the Actions and gems
- `CNAME` — custom domain config; do not edit, DNS is already set up

The earlier Markdown pages (About, CV, Work, Writing and the first post) and
the `minima` theme were removed while unused; they are in git history before
this change if needed again.

## Local preview

Requires Ruby and Bundler.

```bash
gem install bundler
bundle install
bundle exec jekyll serve
```

Then open http://localhost:4000. `jekyll serve` watches for changes and
rebuilds automatically; stop it with Ctrl-C.

## Deploying

Push to `main`. The `Build and deploy site` workflow builds the site with the
exact Jekyll version in `Gemfile.lock` (the same one `bundle exec jekyll
serve` uses locally) and publishes it. Changes are usually live within a
couple of minutes at https://michaelchapman.me. Pull requests get a build
check but are not deployed.

This needs the repository's Pages source set to **GitHub Actions**
(Settings → Pages → Build and deployment → Source).

The `Check links` workflow checks every link on the built site on each push
and weekly, so a dead external link shows up as a failed run.
