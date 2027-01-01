// Exotic pricing maths for the Derivatives exhibit (pure functions, no DOM).
// Black-Scholes with rates and carry, Reiner-Rubinstein up-and-out call, the
// Broadie-Glasserman-Kou shift for daily monitoring, and a survival-weighted
// vanna-volga smile adjustment on three pillars (25-delta put, ATM, 25-delta call).

export const MKT = { r: 0.04, q: 0.01, atm: 0.25, rr25: -0.03, bf25: 0.01 };   // synthetic market, example only

// Normal CDF to double precision (Marsaglia 2004 series; tails by symmetry, 0/1 past 38 sd).
export function N(x) {
  if (x < -38) return 0;
  if (x > 38) return 1;
  if (x < -7) return 1 - N(-x);   // the series converges slowly far out: use symmetry only where safe
  let s = x, t = 0, b = x; const q = x * x;
  for (let i = 1; s !== t; ) s = (t = s) + (b *= q / (i += 2));
  return 0.5 + s * Math.exp(-0.5 * q - 0.91893853320467274178);
}
const phi = (x) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);

// Acklam's inverse normal (|error| < 1.2e-9), refined by one Halley step.
export function invN(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425; let x;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  else if (p <= 1 - lo) { const q = p - 0.5, r = q * q; x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
  else { const q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const e = N(x) - p, u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
  return x - u / (1 + x * u / 2);
}

// Black-Scholes call with rate r and carry q, plus vega / vanna / volga.
export function bs(S, K, T, sig, r = MKT.r, q = MKT.q) {
  const v = sig * Math.sqrt(T), d1 = (Math.log(S / K) + (r - q + sig * sig / 2) * T) / v, d2 = d1 - v;
  const dq = Math.exp(-q * T), dr = Math.exp(-r * T);
  const price = S * dq * N(d1) - K * dr * N(d2);
  const vega = S * dq * phi(d1) * Math.sqrt(T);
  return { price, delta: dq * N(d1), vega, vanna: -dq * phi(d1) * d2 / sig, volga: vega * d1 * d2 / sig };
}

// Up-and-out call, continuous monitoring, no rebate (Reiner-Rubinstein, as in Haug), K < H.
export function upOut(S, K, H, T, sig, r = MKT.r, q = MKT.q) {
  if (S >= H) return 0;
  const b = r - q, v = sig * Math.sqrt(T), mu = (b - sig * sig / 2) / (sig * sig);
  const eq = Math.exp((b - r) * T), er = Math.exp(-r * T), m1 = (1 + mu) * v;
  const x1 = Math.log(S / K) / v + m1, x2 = Math.log(S / H) / v + m1;
  const y1 = Math.log(H * H / (S * K)) / v + m1, y2 = Math.log(H / S) / v + m1;
  const hs = H / S, p1 = Math.pow(hs, 2 * (mu + 1)), p0 = Math.pow(hs, 2 * mu);
  const A = S * eq * N(x1) - K * er * N(x1 - v);
  const B = S * eq * N(x2) - K * er * N(x2 - v);
  const C = S * eq * p1 * N(-y1) - K * er * p0 * N(-y1 + v);
  const D = S * eq * p1 * N(-y2) - K * er * p0 * N(-y2 + v);
  return Math.max(0, A - B + C - D);
}

// Daily fixings instead of continuous monitoring: shift an up barrier by exp(+0.5826 sig sqrt(dt)) (BGK 1997).
export const bgk = (H, sig, dt = 1 / 365) => H * Math.exp(0.5826 * sig * Math.sqrt(dt));

// Risk-neutral probability that spot never touches H (> S) before T.
export function noTouch(S, H, T, sig, r = MKT.r, q = MKT.q) {
  if (S >= H) return 0;
  const nu = r - q - sig * sig / 2, v = sig * Math.sqrt(T), h = Math.log(H / S);
  return Math.max(0, N((h - nu * T) / v) - Math.pow(H / S, 2 * nu / (sig * sig)) * N((-h - nu * T) / v));
}

// The three smile pillars at maturity T: strikes from spot deltas, vols from ATM, RR and BF.
export function pillars(S, T, m = MKT) {
  const s25c = m.atm + m.bf25 + m.rr25 / 2, s25p = m.atm + m.bf25 - m.rr25 / 2;
  const fwd = (sig) => (m.r - m.q + sig * sig / 2) * T, eq = Math.exp(m.q * T);
  const dc = invN(0.25 * eq), dp = -invN(0.25 * eq);          // d1 of the 25-delta call / put
  return [
    { K: S * Math.exp(-dp * s25p * Math.sqrt(T) + fwd(s25p)), sig: s25p },   // 25-delta put
    { K: S * Math.exp(fwd(m.atm)), sig: m.atm },                              // ATM, delta-neutral straddle
    { K: S * Math.exp(-dc * s25c * Math.sqrt(T) + fwd(s25c)), sig: s25c },   // 25-delta call
  ];
}

const solve3 = (A, y) => {   // Cramer
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(A);
  return [0, 1, 2].map((c) => det(A.map((row, i) => row.map((v, j) => (j === c ? y[i] : v)))) / D);
};

// Greeks of any price function f(S, sig) by central differences.
export function greeks(f, S, sig) {
  const hs = 1e-3 * S, hv = 1e-3;
  const v0 = f(S, sig), vu = f(S, sig + hv), vd = f(S, sig - hv);
  return {
    price: v0,
    vega: (vu - vd) / (2 * hv),
    volga: (vu - 2 * v0 + vd) / (hv * hv),
    vanna: (f(S + hs, sig + hv) - f(S + hs, sig - hv) - f(S - hs, sig + hv) + f(S - hs, sig - hv)) / (4 * hs * hv),
  };
}

// Vanna-volga: replicate the exotic's vega, vanna and volga with the three pillars, charge their
// smile cost, weighted by the survival probability (the barrier's common market variant).
export function vannaVolga(S, T, f, m = MKT, weightBySurvival = null) {
  const P = pillars(S, T, m);
  const g = greeks(f, S, m.atm);
  const pg = P.map((p) => bs(S, p.K, T, m.atm, m.r, m.q));
  const w = solve3([pg.map((x) => x.vega), pg.map((x) => x.vanna), pg.map((x) => x.volga)], [g.vega, g.vanna, g.volga]);
  const cost = P.map((p, i) => bs(S, p.K, T, p.sig, m.r, m.q).price - pg[i].price);
  const adj = w.reduce((a, wi, i) => a + wi * cost[i], 0);
  const p = weightBySurvival == null ? 1 : weightBySurvival;
  return { flat: g.price, price: g.price + p * adj, adj: p * adj, weights: w, pillars: P };
}
