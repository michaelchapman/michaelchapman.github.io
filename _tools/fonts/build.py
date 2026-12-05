"""Builds the site's self-hosted web fonts into /assets/fonts/.

    cd _tools/fonts && npm install && python3 build.py

Copies the Latin and Latin Extended woff2 files for each face below from the
@fontsource packages and writes /assets/fonts/fonts.css, which the pages link
instead of Google Fonts. Browsers only download the faces a page actually uses.
All of these fonts are under the SIL Open Font License; each family's licence is
copied beside its files.
"""
import os, re, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
NM = os.path.join(HERE, 'node_modules', '@fontsource')
OUT = os.path.join(HERE, '..', '..', 'assets', 'fonts')
SUBSETS = ('latin-ext', 'latin')

# package: [(weight, style), ...]  Who uses what is noted for the next person to edit this.
FACES = {
    'cinzel-decorative':     [(700, 'normal'), (900, 'normal')],                 # home (King's Line box)
    'im-fell-english-sc':    [(400, 'normal')],                                  # home, Brasshaven
    'im-fell-english':       [(400, 'normal'), (400, 'italic')],                 # King's Line
    'lilita-one':            [(400, 'normal')],                                  # home, Top Banana
    'press-start-2p':        [(400, 'normal')],                                  # home (TimeCat box)
    'archivo':               [(500, 'normal'), (700, 'normal'), (800, 'normal')],# home
    'chakra-petch':          [(500, 'normal'), (600, 'normal'), (700, 'normal')],# home, Drone Season
    'rammetto-one':          [(400, 'normal')],                                  # home (Shoal box)
    'shrikhand':             [(400, 'normal')],                                  # home (Shoal box)
    'nunito':                [(500, 'normal'), (700, 'normal'), (800, 'normal')],# Top Banana
    'public-sans':           [(400, 'normal'), (500, 'normal'), (600, 'normal'), (700, 'normal')],  # King's Line
    'atkinson-hyperlegible': [(400, 'normal'), (700, 'normal')],                 # Drone Season
    'ibm-plex-mono':         [(400, 'normal'), (500, 'normal'), (600, 'normal')],# Drone Season
    'alegreya-sans':         [(500, 'normal'), (700, 'normal'), (800, 'normal')],# Brasshaven
}

if os.path.isdir(OUT):
    shutil.rmtree(OUT)
os.makedirs(OUT)
css = ['/* Self-hosted web fonts, built by _tools/fonts/build.py. SIL Open Font License: see the */\n'
       '/* licence files in this folder. */\n']
total = 0
for pkg, faces in FACES.items():
    shutil.copy(os.path.join(NM, pkg, 'LICENSE'), os.path.join(OUT, f'LICENSE-{pkg}.txt'))
    for weight, style in faces:
        name = f'{weight}' + ('-italic' if style == 'italic' else '')
        src = open(os.path.join(NM, pkg, f'{name}.css')).read()
        blocks = re.findall(r'/\* (\S+) \*/\s*(@font-face \{.*?\})', src, re.S)
        found = 0
        for label, block in blocks:
            if not any(label == f'{pkg}-{s}-{weight}-{style}' for s in SUBSETS):
                continue
            file = f'{label}.woff2'
            shutil.copy(os.path.join(NM, pkg, 'files', file), os.path.join(OUT, file))
            total += os.path.getsize(os.path.join(OUT, file))
            block = re.sub(r'src: [^;]*;', f"src: url({file}) format('woff2');", block)
            css.append(f'/* {label} */\n{block}\n')
            found += 1
        assert found, f'no latin faces for {pkg} {name}'
open(os.path.join(OUT, 'fonts.css'), 'w').write('\n'.join(css))
print(f'wrote {OUT}: {len(FACES)} families, {total // 1024} KB of woff2')
