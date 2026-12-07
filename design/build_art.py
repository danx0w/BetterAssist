"""Generates the vector artwork in public/art/ from code.

Run:  python3 design/build_art.py

Layouts are traced from design/asset-sheet.jpg and design/mockup.webp.
Every piece shares one "b" glyph so the brand mark is identical everywhere.
"""
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "art"
FONT = "system-ui, -apple-system, 'SF Pro Text', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

# Brand colours (from the asset sheet)
MINT = "#2dff8f"     # Bright Mint
TEAL = "#14e290"     # Teal
EMERALD = "#109b5d"  # Emerald
DEEP = "#056b42"     # Deep Teal

# ---------------------------------------------------------------- the "b"
# Drawn in a 100x100 box (glyph spans roughly x 24-76, y 14-85).
# Stem + eccentric bowl, with a thin slit round the lower-right of the
# bowl that gives the mark its "swoosh".
B_SHAPE = ('<path fill-rule="evenodd" d="'
           'M25.5 22.5C25.5 17.5 28.5 15 31.5 15.5C34.5 16 36.5 18.5 36.5 22.5V43'
           'C40.5 39.6 46 38 52 38C64.2 38 74 47.8 74 60S64.2 82 52 82C37.6 82 25.5 72.5 25.5 59Z'
           'M40.8 61.2a11.2 11.4 0 1 0 22.4 0a11.2 11.4 0 1 0 -22.4 0z"/>')
B_SLIT = ('<path d="M67.4 64.5C65.4 73.2 60.6 78.8 53 82.6" fill="none" '
          'stroke="#000" stroke-width="2.3" stroke-linecap="round"/>')


def b_mark(uid: str, paint: str, x=0.0, y=0.0, size=100.0) -> str:
    """The b glyph painted with `paint`, placed in a size x size box at x,y."""
    s = size / 100
    return f'''<g transform="translate({x:.2f} {y:.2f}) scale({s:.4f})">
  <mask id="m-{uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
    <g fill="#fff">{B_SHAPE}</g>{B_SLIT}
  </mask>
  <rect width="100" height="100" fill="{paint}" mask="url(#m-{uid})"/>
</g>'''


def app_icon(uid: str, x=0.0, y=0.0, size=100.0, square=False) -> str:
    """Glossy green app tile with the white b."""
    s = size / 100
    rx = 0 if square else 23
    return f'''<g transform="translate({x:.2f} {y:.2f}) scale({s:.4f})">
  <defs>
    <linearGradient id="ib-{uid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0a7a4d"/>
      <stop offset="0.4" stop-color="#0f9a5c"/>
      <stop offset="0.75" stop-color="#1ec474"/>
      <stop offset="1" stop-color="#4fe3b0"/>
    </linearGradient>
    <radialGradient id="ih-{uid}" cx="0.95" cy="0.98" r="0.55">
      <stop offset="0" stop-color="#8cf7dc" stop-opacity="1"/>
      <stop offset="1" stop-color="#8ff5d6" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="iw-{uid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#e2fbef"/>
    </linearGradient>
    <clipPath id="ic-{uid}"><rect width="100" height="100" rx="{rx}"/></clipPath>
  </defs>
  <g clip-path="url(#ic-{uid})">
    <rect width="100" height="100" fill="url(#ib-{uid})"/>
    <rect width="100" height="100" fill="url(#ih-{uid})"/>
    <path d="M0 0H100V30C66 44 30 47 0 40Z" fill="#fff" opacity="0.09"/>
    <path d="M-10 84C30 66 64 74 110 56V110H-10Z" fill="#fff" opacity="0.05"/>
  </g>
  {"" if square else '<rect x="0.5" y="0.5" width="99" height="99" rx="22.5" fill="none" stroke="#fff" stroke-opacity="0.25"/>'}
  {b_mark(uid + "-b", f"url(#iw-{uid})")}
</g>'''


def svg(w, h, body, defs="", viewbox=None):
    vb = viewbox or f"0 0 {w} {h}"
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" width="{w}" height="{h}">'
            f'<defs>{defs}</defs>{body}</svg>\n')


FX = '''<filter id="soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="5"/></filter>
<filter id="shadow" x="-25%" y="-25%" width="150%" height="170%">
  <feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#056b42" flood-opacity="0.14"/>
</filter>'''

B_GREEN = f'''<linearGradient id="bgreen" x1="0.15" y1="0" x2="0.85" y2="1">
  <stop offset="0" stop-color="{DEEP}"/><stop offset="0.5" stop-color="{EMERALD}"/><stop offset="1" stop-color="{TEAL}"/>
</linearGradient>'''


def check_tile(x, y, w, h, rx, uid):
    return f'''<g>
  <linearGradient id="ct-{uid}" x1="0" y1="0" x2="0.4" y2="1">
    <stop offset="0" stop-color="#34d68a"/><stop offset="1" stop-color="{EMERALD}"/>
  </linearGradient>
  <rect x="{x}" y="{y + 3}" width="{w}" height="{h}" rx="{rx}" fill="{DEEP}" opacity="0.22" filter="url(#soft)"/>
  <rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="url(#ct-{uid})"/>
  <rect x="{x + .5}" y="{y + .5}" width="{w - 1}" height="{h - 1}" rx="{rx - .5}" fill="none" stroke="#fff" stroke-opacity="0.25"/>
  <path d="M{x + w * .28:.1f} {y + h * .52:.1f}l{w * .15:.1f} {h * .15:.1f} {w * .3:.1f}-{h * .31:.1f}" fill="none" stroke="#fff"
    stroke-width="{w * .1:.1f}" stroke-linecap="round" stroke-linejoin="round"/>
</g>'''


# ------------------------------------------------------------ the logos
def logo_icon(square=False):
    return svg(100, 100, app_icon("logo", square=square))


def logo_b():
    """Just the glyph in brand green (for the wordmark), cropped to its bounds."""
    return svg(53, 72, b_mark("solo", "url(#bgreen)"), B_GREEN, viewbox="23.5 13 53 72")


# ------------------------------------------------------- feature cards
# Text-free 412 x 240 cards (the sheet's 1280x720 cards); titles are HTML.
W, H = 412, 240


def card_progress():
    curve = "M155 148C163 128 175 118 186 126S199 147 208 145S228 92 239 91S260 122 272 121S296 90 316 87"
    body = f'''
<radialGradient id="glow" cx="0.5" cy="0.5" r="0.6">
  <stop offset="0" stop-color="#dcf8e9"/><stop offset="1" stop-color="#fff"/>
</radialGradient>
<rect width="{W}" height="{H}" fill="url(#glow)"/>

<!-- back bar-chart panel -->
<rect x="52" y="27" width="101" height="87" rx="8" fill="#effbf5" stroke="#cdeedc" stroke-width="1.2"/>
<rect x="67" y="38" width="36" height="3.6" rx="1.8" fill="#c4ebd5"/>
<rect x="67" y="46" width="24" height="3.6" rx="1.8" fill="#d6f2e3"/>
<linearGradient id="bar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2fcf80"/><stop offset="1" stop-color="{EMERALD}"/></linearGradient>
<rect x="68" y="80" width="10" height="20" rx="1.5" fill="#bfead3"/>
<rect x="85" y="65" width="10" height="35" rx="1.5" fill="#bfead3"/>
<rect x="102" y="75" width="10" height="25" rx="1.5" fill="#bfead3"/>
<rect x="119" y="54" width="10" height="46" rx="1.5" fill="url(#bar)"/>

<!-- main chart panel -->
<rect x="137" y="47" width="195" height="140" rx="8" fill="#fff" filter="url(#shadow)"/>
<rect x="154" y="65" width="72" height="5" rx="2.5" fill="#bfead3"/>
<rect x="154" y="78" width="48" height="5" rx="2.5" fill="#d4f2e2"/>
<linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="{TEAL}" stop-opacity="0.32"/><stop offset="1" stop-color="{TEAL}" stop-opacity="0"/>
</linearGradient>
<path d="{curve}V172H155Z" fill="url(#area)"/>
<linearGradient id="line" x1="0" y1="0" x2="1" y2="0">
  <stop offset="0" stop-color="#6fdca5"/><stop offset="1" stop-color="#35c77e"/>
</linearGradient>
<path d="{curve}" fill="none" stroke="url(#line)" stroke-width="3" stroke-linecap="round"/>
<circle cx="239" cy="91" r="4" fill="{EMERALD}" stroke="#fff" stroke-width="1.5"/>
<circle cx="272" cy="121" r="4" fill="{EMERALD}" stroke="#fff" stroke-width="1.5"/>

{check_tile(306, 25, 50, 49, 11, "a")}
{check_tile(105, 136, 39, 39, 9, "b")}

<!-- b badge -->
<linearGradient id="badge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1fcf6"/><stop offset="1" stop-color="#d4f6e4"/></linearGradient>
<rect x="299" y="148" width="57" height="58" rx="12" fill="url(#badge)" filter="url(#shadow)"/>
<rect x="299.5" y="148.5" width="56" height="57" rx="11.5" fill="none" stroke="#fff" stroke-width="1.2"/>
{b_mark("pb", "url(#bgreen)", 302, 150, 54)}
'''
    return svg(W, H, body, FX + B_GREEN)


def hand(fill="url(#skin)", line="#7cc9a8"):
    """An open hand pointing +x (thumb up); origin at the wrist centre."""
    return f'''<g>
  <path d="M0 -24C10 -27 19 -27 26 -26L39 -41C42 -46 49 -45 49.5 -40C50 -36 47 -31 43 -27C39 -22 40 -18 47 -18
    L87 -16C94 -16 95 -6 88 -5.5L92 -5C99 -5 99 5 92 5.5L88 6C95 6 95 16 88 16.5L80 17C87 17 87 26.5 79 26.5
    L46 26C31 30 14 30 0 27Z" fill="{fill}" stroke="{line}" stroke-width="1.3" stroke-linejoin="round"/>
  <path d="M50 -5.5H86M51 5.5H88M49 16.5H80M24 -24C30 -18 34 -16 40 -16" fill="none" stroke="{line}" stroke-width="1.2" stroke-linecap="round"/>
  <path d="M6 -18C14 -21 22 -21 26 -20" fill="none" stroke="#e4fbf1" stroke-width="4" stroke-linecap="round"/>
</g>'''


def card_help():
    body = f'''
<rect width="{W}" height="{H}" fill="#fff"/>
<radialGradient id="glow" cx="0.51" cy="0.5" r="0.36">
  <stop offset="0" stop-color="#b8f5d6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
</radialGradient>
<rect width="{W}" height="{H}" fill="url(#glow)"/>

<linearGradient id="sleeveL" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#38d58a"/><stop offset="1" stop-color="{EMERALD}"/>
</linearGradient>
<linearGradient id="sleeveR" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#1bb46d"/><stop offset="0.6" stop-color="#3fdc8f"/><stop offset="1" stop-color="#16a664"/>
</linearGradient>
<linearGradient id="cuff" x1="0" y1="0" x2="1" y2="0">
  <stop offset="0" stop-color="#18a564"/><stop offset="1" stop-color="#28c47a"/>
</linearGradient>
<linearGradient id="skin" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#d4f6e6"/><stop offset="1" stop-color="#a9e6cd"/>
</linearGradient>
<linearGradient id="ringA" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#4fe39a"/><stop offset="0.5" stop-color="{EMERALD}"/><stop offset="1" stop-color="#2fcf80"/>
</linearGradient>
<linearGradient id="ringB" x1="1" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#9af2c4"/><stop offset="1" stop-color="#22b96f"/>
</linearGradient>

<!-- twisted ring -->
<ellipse cx="210" cy="102" rx="64" ry="75" fill="none" stroke="{TEAL}" stroke-opacity="0.18" stroke-width="30" filter="url(#soft)"/>
<ellipse cx="210" cy="102" rx="64" ry="75" fill="none" stroke="url(#ringA)" stroke-width="22"/>
<ellipse cx="214" cy="100" rx="56" ry="68" fill="none" stroke="url(#ringB)" stroke-width="9" stroke-opacity="0.75"/>

<!-- left arm -->
<path d="M0 0C42 6 70 48 92 91L80 155C50 150 22 132 0 114Z" fill="url(#sleeveL)"/>
<path d="M92 90L119 99L106 162L79 155Z" fill="url(#cuff)" stroke="#12985a" stroke-width="1" stroke-linejoin="round"/>
<g transform="translate(110 128) rotate(8) scale(1.12)">{hand()}</g>

<!-- right arm -->
<path d="M345 47C370 55 395 66 412 78V196C395 160 370 126 340 115Z" fill="url(#sleeveR)"/>
<path d="M319 45L347 50L341 117L304 111Z" fill="url(#cuff)" stroke="#12985a" stroke-width="1" stroke-linejoin="round"/>
<g transform="translate(316 80) rotate(188) scale(1.12)">{hand()}</g>
'''
    return svg(W, H, body, FX)


def card_mobile():
    body = f'''
<rect width="{W}" height="{H}" fill="#fff"/>
<radialGradient id="halo" cx="0.5" cy="0.5" r="0.5">
  <stop offset="0" stop-color="#9fe9c2"/><stop offset="0.75" stop-color="#c9f3dd"/><stop offset="1" stop-color="#eefbf4"/>
</radialGradient>
<radialGradient id="fade" cx="0.5" cy="0.45" r="0.6">
  <stop offset="0.6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/>
</radialGradient>
<circle cx="239" cy="152" r="128" fill="#e6f8ee"/>
<circle cx="239" cy="152" r="106" fill="url(#halo)"/>
<rect width="{W}" height="{H}" fill="url(#fade)"/>

<linearGradient id="scr" x1="0.1" y1="0" x2="0.75" y2="1">
  <stop offset="0" stop-color="#2a8f6a"/><stop offset="0.45" stop-color="#17b26c"/><stop offset="1" stop-color="#63dcaa"/>
</linearGradient>
<linearGradient id="sheen" x1="0" y1="0" x2="1" y2="0.3">
  <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="0.14"/>
</linearGradient>
<linearGradient id="rim" x1="0" y1="0" x2="1" y2="0">
  <stop offset="0" stop-color="#8e9a94"/><stop offset="0.5" stop-color="#d9e0dc"/><stop offset="1" stop-color="#8e9a94"/>
</linearGradient>

<!-- phone (runs off the bottom of the card) -->
<rect x="165" y="27" width="145" height="250" rx="27" fill="url(#rim)" filter="url(#shadow)"/>
<rect x="167" y="29" width="141" height="250" rx="25" fill="#141b17"/>
<rect x="163.5" y="80" width="2" height="16" rx="1" fill="#9aa6a0"/>
<rect x="163.5" y="102" width="2" height="16" rx="1" fill="#9aa6a0"/>
<rect x="309.5" y="96" width="2" height="26" rx="1" fill="#9aa6a0"/>
<rect x="172" y="34" width="131" height="245" rx="21" fill="url(#scr)"/>
<path d="M248 34H282C294 34 303 43 303 55V150Z" fill="url(#sheen)"/>
<path d="M202 34H273V39C273 44 270 47 265 47H210C205 47 202 44 202 39Z" fill="#141b17"/>
<rect x="228" y="38.5" width="18" height="2.4" rx="1.2" fill="#2b3630"/>
<circle cx="252" cy="39.7" r="1.7" fill="#2b3630"/>
{b_mark("mb", "#ffffff", 188, 100, 100)}
'''
    return svg(W, H, body, FX)


# --------------------------------------------------------- hero banner art
def hero_art():
    HW, HH = 610, 256
    rows = ""
    for i, (y, state) in enumerate([(118, "done"), (147, "open"), (175, "open")]):
        right = (f'<circle cx="384" cy="{y + 12}" r="5" fill="{EMERALD}"/><path d="M381.6 {y + 12}l1.8 1.8 3.2-3.4" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>'
                 if state == "done" else
                 f'<rect x="379" y="{y + 7}" width="10" height="10" rx="2.5" fill="none" stroke="#d4e6dc" stroke-width="1.2"/>')
        rows += f'''<g>
  <rect x="252" y="{y}" width="143" height="24" rx="4" fill="#fff" stroke="#e1f1e8"/>
  <rect x="259.5" y="{y + 6.5}" width="11" height="11" rx="3" fill="#dcf6e9" stroke="#2fbf78" stroke-width="1.2"/>
  <rect x="277" y="{y + 7.5}" width="{58 - i * 4}" height="2.6" rx="1.3" fill="#d3e7dc"/>
  <rect x="277" y="{y + 14}" width="{40 - i * 3}" height="2.4" rx="1.2" fill="#e3efe8"/>
  {right}
</g>'''

    side_items = "".join(
        f'<circle cx="198" cy="{y}" r="2.6" fill="none" stroke="#9fe6c2" stroke-width="1"/>'
        f'<rect x="204" y="{y - 1}" width="20" height="2" rx="1" fill="#7fd9ab"/>' for y in (91, 106, 121))

    body = f'''
<linearGradient id="blob" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#16b06a"/><stop offset="1" stop-color="{EMERALD}"/>
</linearGradient>
<linearGradient id="side" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="{EMERALD}"/><stop offset="1" stop-color="#17a866"/>
</linearGradient>
<linearGradient id="row1" x1="0" y1="0" x2="1" y2="0">
  <stop offset="0" stop-color="{EMERALD}"/><stop offset="1" stop-color="#3fd28c"/>
</linearGradient>
<linearGradient id="arrowG" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#5fe3a0"/><stop offset="1" stop-color="{EMERALD}"/>
</linearGradient>
<clipPath id="win"><rect x="188" y="29" width="340" height="198" rx="9"/></clipPath>

<!-- background shapes -->
<ellipse cx="650" cy="40" rx="350" ry="152" fill="url(#blob)"/>
<path d="M58 270C78 190 128 130 214 98" fill="none" stroke="#fff" stroke-opacity="0.22" stroke-width="20" stroke-linecap="round"/>

<!-- window -->
<rect x="183" y="24" width="350" height="208" rx="13" fill="#fff" fill-opacity="0.45" filter="url(#shadow)"/>
<rect x="183" y="24" width="350" height="208" rx="13" fill="#fff" fill-opacity="0.35" stroke="#fff" stroke-opacity="0.9"/>
<g clip-path="url(#win)">
  <rect x="188" y="29" width="340" height="198" fill="#f2f9f5"/>
  <rect x="188" y="29" width="49" height="198" fill="url(#side)"/>
  <rect x="237" y="29" width="291" height="26" fill="#fff"/>
</g>
{b_mark("hw", "#ffffff", 201, 34, 26)}
<rect x="193" y="71" width="40" height="11" rx="3" fill="#2fbf78"/>
<circle cx="198.5" cy="76.5" r="2.6" fill="#fff"/><rect x="204" y="75.5" width="20" height="2" rx="1" fill="#fff"/>
{side_items}

<rect x="245" y="35" width="153" height="14" rx="7" fill="#eef6f1"/>
<circle cx="252.5" cy="41.5" r="2.6" fill="none" stroke="#6f8a7b" stroke-width="1"/>
<path d="M254.4 43.4l1.8 1.8" stroke="#6f8a7b" stroke-width="1" stroke-linecap="round"/>
<text x="260" y="44" font-family="{FONT}" font-size="5.6" fill="#8ea398">Search…</text>
<circle cx="512" cy="42" r="8" fill="#5b7d68"/>
<circle cx="512" cy="39.6" r="3" fill="#e9d2bd"/>
<path d="M506.2 47.2C507.6 43.9 516.4 43.9 517.8 47.2A8 8 0 0 1 506.2 47.2Z" fill="#2e4a3a"/>

<!-- task panel -->
<rect x="245" y="65" width="158" height="146" rx="6" fill="#fff" fill-opacity="0.75"/>
<text x="252" y="80" font-family="{FONT}" font-size="6.6" font-weight="600" fill="#1d2b22">Task Management</text>
<g fill="#7a8f83"><circle cx="386" cy="77.5" r="0.9"/><circle cx="389.5" cy="77.5" r="0.9"/><circle cx="393" cy="77.5" r="0.9"/></g>
<rect x="252" y="89" width="143" height="24" rx="4" fill="url(#row1)"/>
<rect x="259.5" y="95.5" width="11" height="11" rx="3" fill="#fff"/>
<path d="M262 101l2.2 2.2 3.9-4.2" fill="none" stroke="{EMERALD}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
<rect x="277" y="96.5" width="38" height="2.6" rx="1.3" fill="#fff"/>
<rect x="277" y="103" width="45" height="2.2" rx="1.1" fill="#c5f3da"/>
<path d="M381.5 101l2 2 3.6-3.8" fill="none" stroke="#bff1d6" stroke-width="1.1" stroke-linecap="round"/>
<rect x="398.5" y="90" width="1.6" height="22" rx="0.8" fill="{EMERALD}"/>
{rows}

<!-- help cycle panel -->
<rect x="409" y="65" width="113" height="146" rx="6" fill="#eaf7ef" fill-opacity="0.85"/>
<path d="M432 128A36 36 0 0 1 452 100" fill="none" stroke="url(#arrowG)" stroke-width="7" stroke-linecap="round"/>
<path d="M427 120l5 11 7-9z" fill="{EMERALD}"/>
<path d="M481 102A36 36 0 0 1 500 130" fill="none" stroke="url(#arrowG)" stroke-width="7" stroke-linecap="round"/>
<path d="M480 168A36 36 0 0 0 494 150" fill="none" stroke="url(#arrowG)" stroke-width="7" stroke-linecap="round"/>
<path d="M489 146l9 1-3 9z" fill="{EMERALD}"/>
<path d="M445 168A36 36 0 0 1 432 152" fill="none" stroke="#bfeed5" stroke-width="7" stroke-linecap="round"/>

<!-- two hands meeting -->
<path d="M403 151C418 147 428 146 440 141L444 160C430 165 416 168 403 170Z" fill="{EMERALD}"/>
<path d="M440 141C448 138 458 137 462 140C466 144 458 148 452 149L460 150C464 152 460 158 452 157L444 160Z" fill="#c8f1de" stroke="#8bd6b0" stroke-width="0.9"/>
<path d="M525 104C512 108 502 112 492 118L496 132C506 128 516 124 525 122Z" fill="{EMERALD}"/>
<path d="M492 118C484 120 474 124 470 128C468 132 474 133 480 131L472 134C468 137 472 141 478 139L496 132Z" fill="#c8f1de" stroke="#8bd6b0" stroke-width="0.9"/>
<path d="M447 129L434 134L445 139" fill="none" stroke="#f2d063" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M445 132H468" stroke="#f2d063" stroke-width="5" stroke-linecap="round"/>
<path d="M470 140H500" stroke="{DEEP}" stroke-width="5" stroke-linecap="round"/>
<path d="M496 134L506 140L496 146" fill="none" stroke="{DEEP}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>

<circle cx="466" cy="95" r="13" fill="{EMERALD}" filter="url(#shadow)"/>
<circle cx="466" cy="95" r="8.5" fill="none" stroke="#bff1d6" stroke-width="1.4"/>
<path d="M462 95l3 3 5.5-5.8" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="463" cy="183" r="14" fill="#c9f1db"/>
<circle cx="463" cy="183" r="10" fill="#e3f8ec"/>
<circle cx="463" cy="179.5" r="3.4" fill="{EMERALD}"/>
<path d="M456.5 189C457.5 184.5 468.5 184.5 469.5 189Z" fill="{EMERALD}"/>

<!-- floating list card -->
<rect x="130" y="150" width="87" height="87" rx="7" fill="#fff" filter="url(#shadow)"/>
<text x="139" y="166" font-family="{FONT}" font-size="6" font-weight="600" fill="#1d2b22">Task List</text>
<rect x="135" y="175" width="77" height="15" rx="3.5" fill="#c4f0d7"/>
<circle cx="143.5" cy="182.5" r="4" fill="{EMERALD}"/>
<path d="M141.6 182.6l1.4 1.4 2.5-2.7" fill="none" stroke="#fff" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
<rect x="152" y="181.5" width="32" height="2.2" rx="1.1" fill="#2fbf78"/>
<circle cx="143.5" cy="200" r="3.6" fill="none" stroke="#c3d6cb" stroke-width="1"/>
<rect x="152" y="199" width="26" height="2.2" rx="1.1" fill="#dfe9e3"/>
<rect x="138" y="210.5" width="70" height="0.8" fill="#eef3f0"/>
<circle cx="143.5" cy="222" r="3.6" fill="none" stroke="#c3d6cb" stroke-width="1"/>
<rect x="152" y="221" width="26" height="2.2" rx="1.1" fill="#dfe9e3"/>

<!-- big app icon -->
<rect x="46" y="44" width="94" height="94" rx="22" fill="{DEEP}" opacity="0.3" filter="url(#soft)"/>
{app_icon("hero", 42, 32, 101)}
'''
    return svg(HW, HH, body, FX)


# ------------------------------------------------------------ nav icons
# 24x24, green two-tone like the sheet's tab bar icons.
def nav_icon(body):
    defs = f'''<linearGradient id="st" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#2fcf80"/><stop offset="1" stop-color="{EMERALD}"/>
</linearGradient>
<linearGradient id="pale" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#e6fbf0"/><stop offset="1" stop-color="#c3f2d9"/>
</linearGradient>'''
    return svg(24, 24, body, defs)


ICONS = {
    "home": '''<path d="M3.5 10.6L12 3.6l8.5 7v8.6a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8Z" fill="url(#pale)" stroke="url(#st)" stroke-width="1.8" stroke-linejoin="round"/>
<path d="M9.6 21v-4.6a2.4 2.4 0 0 1 4.8 0V21Z" fill="url(#st)"/>''',
    "tasks": '''<rect x="3.5" y="3.5" width="17" height="17" rx="3.5" fill="url(#pale)" stroke="url(#st)" stroke-width="1.8"/>
<g fill="none" stroke="url(#st)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
<path d="M6.8 8.2l1.1 1.1 2-2.1M6.8 12.4l1.1 1.1 2-2.1M6.8 16.6l1.1 1.1 2-2.1"/>
<path d="M12.3 8.3h5M12.3 12.5h5M12.3 16.7h5"/></g>''',
    "notes": '''<path d="M11 4H6a2.5 2.5 0 0 0-2.5 2.5v11A2.5 2.5 0 0 0 6 20h11a2.5 2.5 0 0 0 2.5-2.5V13" fill="none" stroke="url(#st)" stroke-width="1.9" stroke-linecap="round"/>
<path d="M17.6 3.4a2 2 0 0 1 2.9 2.9l-8.3 8.3-3.8 1 1-3.8Z" fill="url(#pale)" stroke="url(#st)" stroke-width="1.6" stroke-linejoin="round"/>
<path d="M16.2 4.8l2.9 2.9" stroke="url(#st)" stroke-width="1.4"/>''',
    "settings": '''<path fill-rule="evenodd" fill="url(#st)" d="M10.3 2.5h3.4l.5 2.6a7.5 7.5 0 0 1 1.9 1.1l2.5-.9 1.7 2.9-2 1.8a7.6 7.6 0 0 1 0 2.2l2 1.8-1.7 2.9-2.5-.9a7.5 7.5 0 0 1-1.9 1.1l-.5 2.6h-3.4l-.5-2.6a7.5 7.5 0 0 1-1.9-1.1l-2.5.9-1.7-2.9 2-1.8a7.6 7.6 0 0 1 0-2.2l-2-1.8 1.7-2.9 2.5.9a7.5 7.5 0 0 1 1.9-1.1ZM12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8Z"/>
<circle cx="12" cy="12" r="2.1" fill="url(#pale)"/>''',
}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    files = {
        "app-icon.svg": logo_icon(),
        "app-icon-square.svg": logo_icon(square=True),
        "logo-b.svg": logo_b(),
        "feature-progress.svg": card_progress(),
        "feature-help.svg": card_help(),
        "feature-mobile.svg": card_mobile(),
        "hero-art.svg": hero_art(),
        **{f"icon-{k}.svg": nav_icon(v) for k, v in ICONS.items()},
    }
    for name, text in files.items():
        (OUT / name).write_text(text)
        print(f"wrote public/art/{name} ({len(text):,} bytes)")


if __name__ == "__main__":
    main()
