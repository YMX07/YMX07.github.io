"""Update the Eagle Eye card on the General's site (ymx07.github.io).

Rewrites, in the site's index.html:
  - the stats block between <!-- eagle-stats:start --> and <!-- eagle-stats:end -->:
    vs hold 50/50, Sharpe, vol, max DD (the Live tab's figures),
  - the chart block between <!-- eagle-chart:start --> and <!-- eagle-chart:end -->
    (inline SVG in the site's own style: Inter / IBM Plex Mono, ink on paper),
  - the card's figures: account return, 50/50 buy-and-hold, since, and the "as of" date.

One source for the whole card (2027-01-01, the General): the Deribit testnet
account, exactly as the dashboard's Live tab shows it (/api/live/performance):
account equity vs the same starting capital held 50/50, in BTC, in ETH, from the
account's first signal. Figures rounded toward the less flattering side. Never commits or pushes: that stays a human decision.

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


def ceil2(x):
    return math.ceil(x * 100 - 1e-9) / 100


def floor2(x):
    return math.floor(x * 100 + 1e-9) / 100


def _daily(curve, base):
    """Per UTC day: the last sample's return (%) and the day's deepest drawdown (%)
    measured over EVERY sample, so the chart's trough equals the account's max DD."""
    last, dd, peak = {}, {}, -1e18
    for p in curve:
        d = dt.date.fromisoformat(p["t"][:10])
        v = p["usd"]
        peak = max(peak, v)
        last[d] = (v / base - 1) * 100
        dd[d] = min(dd.get(d, 0.0), (v / peak - 1) * 100)
    return last, dd


def build():
    """Everything from ONE record: the Deribit testnet account (dashboard Live tab,
    /api/live/performance), account equity vs the 50/50, BTC and ETH holds of the same
    starting capital, all from the account's first signal."""
    perf = get("/api/live/performance")
    assert perf.get("available"), "account performance unavailable"
    base = perf["strategy_curve"][0]["usd"]
    sysd, ddsys = _daily(perf["strategy_curve"], base)
    mix, ddmix = _daily(perf["hodl_curve"], base)
    btc, _ = _daily(perf["hodl_btc_curve"], base)
    eth, _ = _daily(perf["hodl_eth_curve"], base)
    since = dt.datetime.fromisoformat(perf["first_signal"].replace("Z", "+00:00"))
    return sysd, mix, btc, eth, ddsys, ddmix, perf, since, dt.datetime.now(UTC)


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


def svg(sysd, mix, btc, eth, ddsys=None, ddmix=None, W=760, H=330, L=46, R=86, T=12, PH=212, DH=64, step=10, cls="chart-d", fs=11):
    """Main panel (returns, rebased 0% at the first signal) + drawdown strip. No metric numbers."""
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
    dsys, dmix = ddsys or _dd(sysd), ddmix or _dd(mix)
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
    return (f'<svg viewBox="0 0 {W} {Ht}" width="100%" role="img" aria-label="Eagle Eye testnet account return '
            f'versus buy and hold (50/50, BTC, ETH) from the first signal, with drawdowns" class="{cls}">'
            + "".join(g) + "</svg>")


def main(site):
    sys.stdout.reconfigure(encoding="utf-8")
    sysd, mix, btc, eth, ddsys, ddmix, perf, since, now = build()
    m, h = perf["metrics"], perf["hodl"]
    ret, hld = floor1(m["return_pct"]), ceil1(h["return_pct"])
    alpha = floor1(m["return_pct"] - h["return_pct"])
    last = lambda s_: max(s_.items())[1]
    sd = f"{since.day} {since:%b}"
    legend = ('<div class="chartleg">'
              f'<span><i class="sw" style="border-color:{SYS_C}"></i>Eagle Eye <b style="color:{SYS_C}">{pct(ret)}</b></span>'
              f'<span><i class="sw dash" style="border-color:{MIX_C}"></i>Hold 50/50 <b>{pct(hld)}</b></span>'
              f'<span><i class="sw" style="border-color:{BTC_C}"></i>Hold BTC <b style="color:{BTC_C}">{pct(ceil1(last(btc)))}</b></span>'
              f'<span><i class="sw" style="border-color:{ETH_C}"></i>Hold ETH <b style="color:{ETH_C}">{pct(ceil1(last(eth)))}</b></span>'
              f'<span class="chartnote">Deribit testnet account · rebased 0% on {sd}</span></div>')
    block = ("<!-- eagle-chart:start -->\n      " + legend + "\n      " + svg(sysd, mix, btc, eth, ddsys, ddmix) + "\n      "
             + svg(sysd, mix, btc, eth, ddsys, ddmix, W=340, R=62, L=40, PH=200, DH=56, step=20, cls="chart-m", fs=10)
             ) + "\n      <!-- eagle-chart:end -->"
    stats = ("<!-- eagle-stats:start -->\n      " + '<div class="data acct">'
             f'<span>vs hold 50/50&nbsp; <b>{"+" if alpha >= 0 else chr(8722)}{abs(alpha):.1f} pts</b></span>'
             f'<span>Sharpe&nbsp; <b>{floor2(m["sharpe"]):.2f}</b></span>'
             f'<span>vol&nbsp; <b>{ceil1(m["vol_pct"]):.1f}%</b></span>'
             f'<span>max DD&nbsp; <b>{chr(8722)}{ceil1(m["max_dd_pct"]):.1f}%</b></span>'
             "</div>\n      <!-- eagle-stats:end -->")
    p = Path(site) / "index.html"
    s = p.read_text(encoding="utf-8")
    n0 = len(s)
    for mark, body in (("chart", block), ("stats", stats)):
        assert "\u2014" not in body, f"em-dash in {mark} block"
        s, k = re.subn(rf"<!-- eagle-{mark}:start -->.*?<!-- eagle-{mark}:end -->", lambda _: body, s, flags=re.S)
        assert k == 1, f"{mark} markers found {k}x"
    s, k1 = re.subn(r"(account return&nbsp; <b>)[^<]*(</b>)", lambda m_: m_[1] + pct(ret) + m_[2], s)
    s, k2 = re.subn(r"(buy-and-hold 50/50 BTC/ETH&nbsp; <b>)[^<]*(</b>)", lambda m_: m_[1] + pct(hld) + m_[2], s)
    s, k3 = re.subn(r"(<span class=\"neg\">since&nbsp; <b>)[^<]*(</b>)", lambda m_: m_[1] + f"{since.day} {since:%b %Y}" + m_[2], s)
    s, k4 = re.subn(r"as of \d{1,2} [A-Z][a-z]{2} \d{4}", f"as of {now.day} {now:%b %Y}", s)
    assert (k1, k2, k3, k4) == (1, 1, 1, 1), (k1, k2, k3, k4)
    p.write_text(s, encoding="utf-8")
    print(f"{now:%Y-%m-%d %H:%M} UTC | account {pct(ret)} | 50/50 hold {pct(hld)} | vs hold {alpha:+.1f} pts | "
          f"Sharpe {m['sharpe']} vol {m['vol_pct']} maxDD {m['max_dd_pct']} | chart DD trough {min(ddsys.values()):.2f}% | "
          f"{len(sysd)} days from {since:%Y-%m-%d} | index.html {n0} -> {len(s)} bytes")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\Youssef\Desktop\MONEY\Swiss Knife\YMX07.github.io")
