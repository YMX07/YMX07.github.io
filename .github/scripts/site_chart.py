"""Update the Eagle Eye card on the General's site (ymx07.github.io).

Rewrites, in the site's index.html:
  - the stats block between <!-- eagle-stats:start --> and <!-- eagle-stats:end -->:
    the Deribit testnet account's metrics (same figures as the dashboard's Live tab,
    /api/live/performance) and the two books' returns on their $300k engaged each,
  - the chart block between <!-- eagle-chart:start --> and <!-- eagle-chart:end -->
    (inline SVG in the site's own style: Inter / IBM Plex Mono, ink on paper),
  - the three figures of the card: return on engaged capital, 50/50 buy-and-hold,
    and the "as of" date.

Same bases as the LinkedIn MtM: book = forward P&L (closed + open) on the $600k
engaged; buy and hold 50/50 BTC/ETH from the 6 Sep 2026 daily open of the perps
(BTC 79,811.5 / ETH 2,497.9). Figures rounded to 1 decimal toward the less
flattering side. Never commits or pushes: that stays a human decision.

Usage:  python scripts/site_chart.py "C:/Users/Youssef/Desktop/MONEY/Swiss Knife/YMX07.github.io"
Auth:   $EAGLE_API_TOKEN (the site repo's hourly Action, read-only site token) or
        ~/.eagle_api_token (Bearer). Never printed.
The site repo carries a copy in .github/scripts/: keep the two in step.
"""
import datetime as dt
import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path

API = "https://deribit.fly.dev"
ENGAGED = 600_000.0
START = dt.date(2026, 9, 6)
BASE = {"BTC": 79811.5, "ETH": 2497.9}
UTC = dt.timezone.utc


def get(path):
    # EAGLE_API_TOKEN: the hourly GitHub Action (a read-only site token); else the laptop file.
    tok = os.environ.get("EAGLE_API_TOKEN") or Path(os.path.expanduser("~/.eagle_api_token")).read_text().strip()
    out = subprocess.run(
        ["curl", "-sf", "-m", "120", "-H", f"Authorization: Bearer {tok}", API + path],
        capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def floor1(x):
    return math.floor(x * 10 + 1e-9) / 10


def ceil1(x):
    return math.ceil(x * 10 - 1e-9) / 10


def pct(x):
    return ("+" if x >= 0 else "\u2212") + f"{abs(x):.1f}%"


BOOKS = (("BTC", "the accountant"), ("ETH", "the tracker"))
PER_BOOK = ENGAGED / 2


def ceil2(x):
    return math.ceil(x * 100 - 1e-9) / 100


def floor2(x):
    return math.floor(x * 100 + 1e-9) / 100


def stats_block(fwd):
    """Account metrics (Live tab: Deribit's own equity record) + one line per book.
    Rounded toward the less flattering side. None if the account route can't be read:
    the caller then keeps the last published block."""
    try:
        perf = get("/api/live/performance")
    except Exception:
        return None
    m, h = perf.get("metrics") or {}, perf.get("hodl") or {}
    if not perf.get("available") or "return_pct" not in m or "return_pct" not in h:
        return None
    since = dt.datetime.fromisoformat(perf["first_signal"].replace("Z", "+00:00"))
    alpha = floor1(m["return_pct"] - h["return_pct"])
    acct = ('<div class="data acct">'
            f'<span class="k">Deribit testnet account</span>'
            f'<span>return&nbsp; <b>{pct(floor1(m["return_pct"]))}</b></span>'
            f'<span>vs hold 50/50&nbsp; <b>{"+" if alpha >= 0 else chr(8722)}{abs(alpha):.1f} pts</b></span>'
            f'<span>Sharpe&nbsp; <b>{floor2(m["sharpe"]):.2f}</b></span>'
            f'<span>vol&nbsp; <b>{ceil1(m["vol_pct"]):.1f}%</b></span>'
            f'<span>max DD&nbsp; <b>{chr(8722)}{ceil1(m["max_dd_pct"]):.1f}%</b></span>'
            f'<span>since&nbsp; <b>{since.day} {since:%b %Y}</b></span></div>')
    books = []
    for a, nick in BOOKS:
        b = (fwd.get("by_asset") or {}).get(a)
        if not b:
            continue
        r = floor1((b["net_usd"] + (b.get("unrealized_usd") or 0.0)) / PER_BOOK * 100)
        books.append(f'<span>{a}, &ldquo;{nick}&rdquo;&nbsp; <b>{pct(r)}</b> on deployed capital</span>')
    line = f'<div class="data books">{"".join(books)}</div>' if books else ""
    return "<!-- eagle-stats:start -->\n      " + acct + ("\n      " + line if line else "") + "\n      <!-- eagle-stats:end -->"


def build():
    f = get("/api/strategies/portfolio-summary")["forward"]
    now = dt.datetime.now(UTC)
    total = f["net_usd"] + (f.get("unrealized_usd") or 0.0)
    sysd = {START: 0.0}
    for p in f["curve"]:
        d = dt.date.fromisoformat(p["t"][:10])
        if START <= d < now.date():
            sysd[d] = p["cum_usd"] / ENGAGED * 100
    sysd[now.date()] = total / ENGAGED * 100

    hold = {}
    for a in ("BTC", "ETH"):
        rows = get(f"/api/options/ohlcv?instrument={a}-PERPETUAL&resolution=1D&count=400")
        by = {dt.datetime.fromtimestamp(r["time"], UTC).date(): r for r in rows}
        assert abs(by[START]["open"] - BASE[a]) < 1e-6, (a, by[START]["open"])
        hold[a] = {d: (r["close"] / BASE[a] - 1) * 100 for d, r in by.items() if d >= START}
        hold[a][START - dt.timedelta(days=1)] = 0.0   # anchor: the 6 Sep open
    days = sorted(set(hold["BTC"]) & set(hold["ETH"]))
    mix = {d: (hold["BTC"][d] + hold["ETH"][d]) / 2 for d in days}
    btc = {d: hold["BTC"][d] for d in days}
    eth = {d: hold["ETH"][d] for d in days}
    return sysd, mix, btc, eth, now, total, f


SYS_C, MIX_C, BTC_C, ETH_C = "#3d8bfd", "#ece8df", "#f7931a", "#a5adff"
GRID, MUT, RED = "rgba(236,232,223,.07)", "#8a8f98", "#ff4d4f"


def _dd(s):
    """Drawdown in % of the running peak, on the same base as the curve."""
    out, peak = {}, -1e9
    for d, v in sorted(s.items()):
        eq = 1 + v / 100
        peak = max(peak, eq)
        out[d] = (eq / peak - 1) * 100
    return out


def _spread(ys, gap, lo, hi):
    """Move end labels apart so pills never overlap (keeps order)."""
    order = sorted(range(len(ys)), key=lambda i: ys[i])
    out = list(ys)
    for k in range(1, len(order)):
        a, b = order[k - 1], order[k]
        if out[b] - out[a] < gap:
            out[b] = out[a] + gap
    over = max(0.0, out[order[-1]] - hi)
    for i in order:
        out[i] = max(lo, out[i] - over)
    return out


def svg(sysd, mix, btc, eth, W=760, H=330, L=46, R=86, T=12, PH=212, DH=64, step=10, cls="chart-d", fs=11):
    """Main panel (returns, rebased 0% on 6 Sep) + drawdown strip. No metric numbers."""
    series = [sysd, mix, btc, eth]
    x0 = min(min(s) for s in series)
    x1 = max(max(s) for s in series)
    allv = [v for s in series for v in s.values()]
    lo = math.floor(min(allv) / step) * step
    hi = math.ceil(max(allv) / step) * step
    span = (x1 - x0).days or 1
    X = lambda d: L + (d - x0).days / span * (W - L - R)
    Y = lambda v: T + (hi - v) / (hi - lo) * PH
    pts = lambda s, f=Y: " L".join(f"{X(d):.1f},{f(v):.1f}" for d, v in sorted(s.items()))
    mono = f"font-family:var(--mono);font-size:{fs}px"
    g = [f'<defs><linearGradient id="{cls}-fill" x1="0" y1="0" x2="0" y2="1">'
         f'<stop offset="0" stop-color="{SYS_C}" stop-opacity=".28"/><stop offset="1" stop-color="{SYS_C}" stop-opacity="0"/>'
         f'</linearGradient><linearGradient id="{cls}-ddfill" x1="0" y1="0" x2="0" y2="1">'
         f'<stop offset="0" stop-color="{RED}" stop-opacity=".30"/><stop offset="1" stop-color="{RED}" stop-opacity=".04"/>'
         f'</linearGradient></defs>']
    for v in range(lo, hi + 1, step):
        g.append(f'<path d="M{L},{Y(v):.1f} H{W - R}" stroke="{"rgba(236,232,223,.22)" if v == 0 else GRID}" stroke-width="1"/>')
        lab = "0%" if v == 0 else pct(v).replace(".0", "")
        g.append(f'<text x="{L - 8}" y="{Y(v) + 3.5:.1f}" text-anchor="end" style="{mono};fill:{MUT}">{lab}</text>')
    yb = T + PH + DH + 30
    m = dt.date(x0.year, x0.month, 1)
    while m <= x1:
        if m > x0:
            g.append(f'<path d="M{X(m):.1f},{T} V{T + PH}" stroke="{GRID}" stroke-dasharray="3 4"/>')
            g.append(f'<text x="{X(m):.1f}" y="{T + PH + 16}" text-anchor="middle" style="{mono};fill:{MUT}">{m:%b}</text>')
        m = dt.date(m.year + (m.month == 12), m.month % 12 + 1, 1)
    # system area, then the holds, then the system line on top
    ds = sorted(sysd)
    g.append(f'<path d="M{X(ds[0]):.1f},{Y(0):.1f} L{pts(sysd)} L{X(ds[-1]):.1f},{Y(0):.1f} Z" fill="url(#{cls}-fill)"/>')
    g.append(f'<path d="M{pts(btc)}" fill="none" stroke="{BTC_C}" stroke-width="1.3" stroke-opacity=".9" stroke-linejoin="round"/>')
    g.append(f'<path d="M{pts(eth)}" fill="none" stroke="{ETH_C}" stroke-width="1.3" stroke-opacity=".9" stroke-linejoin="round"/>')
    g.append(f'<path d="M{pts(mix)}" fill="none" stroke="{MIX_C}" stroke-width="1.6" stroke-dasharray="5 3" stroke-linejoin="round"/>')
    g.append(f'<path d="M{pts(sysd)}" fill="none" stroke="{SYS_C}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>')
    # end-label pills
    ends = [(sysd, SYS_C, "#fff", floor1), (mix, MIX_C, "#07090d", ceil1), (btc, BTC_C, "#07090d", ceil1), (eth, ETH_C, "#07090d", ceil1)]
    ys = _spread([Y(max(s.items())[1]) for s, *_ in ends], fs + 6, T + 6, T + PH - 6)
    pw, ph = 6.2 * fs * 0.62 + 30, fs + 6
    for (s, col, txt, rnd), y in zip(ends, ys):
        dl, vl = max(s.items())
        g.append(f'<circle cx="{X(dl):.1f}" cy="{Y(vl):.1f}" r="2.6" fill="{col}"/>')
        g.append(f'<rect x="{W - R + 6:.1f}" y="{y - ph / 2:.1f}" width="{pw:.1f}" height="{ph}" rx="2" fill="{col}"/>')
        g.append(f'<text x="{W - R + 6 + pw / 2:.1f}" y="{y + fs * 0.36:.1f}" text-anchor="middle" '
                 f'style="{mono};font-weight:600;fill:{txt}">{pct(rnd(vl))}</text>')
    # drawdown strip
    dsys, dmix = _dd(sysd), _dd(mix)
    dlo = min(min(dsys.values()), min(dmix.values()))
    top = T + PH + 30
    YD = lambda v: top + 14 + (v / dlo if dlo else 0) * (DH - 14)
    g.append(f'<text x="{L}" y="{top + 4}" style="{mono};font-size:{fs - 1.5}px;letter-spacing:.08em">'
             f'<tspan fill="{RED}">DRAWDOWN</tspan><tspan fill="{MUT}"> · </tspan><tspan fill="{SYS_C}">SYSTEM</tspan>'
             f'<tspan fill="{MUT}"> vs </tspan><tspan fill="{MIX_C}">HOLD 50/50</tspan></text>')
    g.append(f'<path d="M{L},{YD(0):.1f} H{W - R}" stroke="rgba(236,232,223,.18)" stroke-width="1"/>')
    dm = sorted(dmix)
    g.append(f'<path d="M{X(dm[0]):.1f},{YD(0):.1f} L{pts(dmix, YD)} L{X(dm[-1]):.1f},{YD(0):.1f} Z" fill="rgba(236,232,223,.06)"/>')
    g.append(f'<path d="M{pts(dmix, YD)}" fill="none" stroke="{MUT}" stroke-width="1.2"/>')
    dd_ = sorted(dsys)
    g.append(f'<path d="M{X(dd_[0]):.1f},{YD(0):.1f} L{pts(dsys, YD)} L{X(dd_[-1]):.1f},{YD(0):.1f} Z" fill="url(#{cls}-ddfill)"/>')
    g.append(f'<path d="M{pts(dsys, YD)}" fill="none" stroke="{RED}" stroke-width="1.6"/>')
    Ht = top + DH + 6
    return (f'<svg viewBox="0 0 {W} {Ht}" width="100%" role="img" aria-label="Eagle Eye return on engaged capital '
            f'versus buy and hold (50/50, BTC, ETH) since 6 Sep 2026, with drawdowns" class="{cls}">'
            + "".join(g) + "</svg>")


def main(site):
    sys.stdout.reconfigure(encoding="utf-8")
    sysd, mix, btc, eth, now, total, fwd = build()
    eng, hld = floor1(total / ENGAGED * 100), ceil1(max(mix.items())[1])
    last = lambda s: max(s.items())[1]
    legend = ('<div class="chartleg">'
              f'<span><i class="sw" style="border-color:{SYS_C}"></i>Eagle Eye <b style="color:{SYS_C}">{pct(eng)}</b></span>'
              f'<span><i class="sw dash" style="border-color:{MIX_C}"></i>Hold 50/50 <b>{pct(hld)}</b></span>'
              f'<span><i class="sw" style="border-color:{BTC_C}"></i>Hold BTC <b style="color:{BTC_C}">{pct(ceil1(last(btc)))}</b></span>'
              f'<span><i class="sw" style="border-color:{ETH_C}"></i>Hold ETH <b style="color:{ETH_C}">{pct(ceil1(last(eth)))}</b></span>'
              '<span class="chartnote">return on engaged capital · rebased 0% on 6 Sep</span></div>')
    block = ("<!-- eagle-chart:start -->\n      " + legend + "\n      " + svg(sysd, mix, btc, eth) + "\n      "
             + svg(sysd, mix, btc, eth, W=340, R=62, L=40, PH=200, DH=56, step=20, cls="chart-m", fs=10)
             ) + "\n      <!-- eagle-chart:end -->"
    p = Path(site) / "index.html"
    s = p.read_text(encoding="utf-8")
    n0 = len(s)
    s, k = re.subn(r"<!-- eagle-chart:start -->.*?<!-- eagle-chart:end -->", lambda _: block, s, flags=re.S)
    assert k == 1, f"chart markers found {k}x"
    s, k1 = re.subn(r"(return on engaged capital&nbsp; <b>)[^<]*(</b>)", lambda m: m[1] + pct(eng) + m[2], s)
    s, k2 = re.subn(r"(buy-and-hold 50/50 BTC/ETH&nbsp; <b>)[^<]*(</b>)", lambda m: m[1] + pct(hld) + m[2], s)
    s, k3 = re.subn(r"as of \d{1,2} [A-Z][a-z]{2} \d{4}", f"as of {now.day} {now:%b %Y}", s)
    assert (k1, k2, k3) == (1, 1, 1), (k1, k2, k3)
    assert "\u2014" not in block, "em-dash in chart block"
    stats = stats_block(fwd)
    if stats:
        assert "\u2014" not in stats, "em-dash in stats block"
        s, k4 = re.subn(r"<!-- eagle-stats:start -->.*?<!-- eagle-stats:end -->", lambda _: stats, s, flags=re.S)
        assert k4 == 1, f"stats markers found {k4}x"
    p.write_text(s, encoding="utf-8")
    print(f"{now:%Y-%m-%d %H:%M} UTC | book {total:,.0f} -> {pct(eng)} engaged | 50/50 hold {pct(hld)} | "
          f"BTC {pct(ceil1(last(btc)))} ETH {pct(ceil1(last(eth)))} | {len(sysd)} system pts, {len(mix)} hold pts | "
          f"stats {'updated' if stats else 'kept (account route unreadable)'} | index.html {n0} -> {len(s)} bytes")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\Youssef\Desktop\MONEY\Swiss Knife\YMX07.github.io")
