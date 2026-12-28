import _DEFAULT_HKJC_DATA from "./hkjc_data.json";

const HKJC_DATA = (typeof window !== "undefined" && window.__HKJC_DATA__) || _DEFAULT_HKJC_DATA;
export { HKJC_DATA };

export const WIND_DIRS = [
  { code: "N", label: "北", deg: 0 },
  { code: "NE", label: "東北", deg: 45 },
  { code: "E", label: "東", deg: 90 },
  { code: "SE", label: "東南", deg: 135 },
  { code: "S", label: "南", deg: 180 },
  { code: "SW", label: "西南", deg: 225 },
  { code: "W", label: "西", deg: 270 },
  { code: "NW", label: "西北", deg: 315 }
];

export const POOL_LABELS = {
  WIN: "獨贏",
  PLA: "位置",
  QIN: "連贏",
  QP: "位置Q",
  F4: "四連環",
  QTT: "四重彩"
};

const DEFAULT_WEIGHTS = {
  form: 0.29,
  jockey: 0.18,
  distance: 0.17,
  weight: 0.10,
  draw: 0.09,
  trainer: 0.08,
  wind: 0.05,
  going_gear: 0.04
};

const jockeyMap = Object.fromEntries(HKJC_DATA.jockeys.map(j => [j.name, j]));
const trainerMap = Object.fromEntries(HKJC_DATA.trainers.map(t => [t.name, t]));

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseTimeSec(str) {
  if (!str) return null;
  const parts = String(str).trim().replace(/:/g, ".").split(".");
  if (parts.length === 3) {
    const m = parseInt(parts[0], 10);
    const s = parseInt(parts[1], 10);
    const h = parseInt(parts[2], 10);
    if (!isNaN(m) && !isNaN(s) && !isNaN(h)) return m * 60 + s + h / 100;
  }
  return null;
}

function ebRate(ok, n, prior = 0.3, strength = 35) {
  return (ok + prior * strength) / (n + strength);
}

export function getWindComponents(venue, windDirCode, windSpeed) {
  const track = HKJC_DATA.tracks[venue] || HKJC_DATA.tracks.HV;
  const wObj = WIND_DIRS.find(d => d.code === windDirCode) || WIND_DIRS[1];
  const rad = ((wObj.deg - track.home_straight_bearing_deg) * Math.PI) / 180;
  return {
    headwind: windSpeed * Math.cos(rad),
    crosswind: Math.abs(windSpeed * Math.sin(rad)),
    windDeg: wObj.deg,
    windLabel: wObj.label,
    trackBearing: track.home_straight_bearing_deg
  };
}

export function scoreRace(race, windDir = "NE", windSpeed = 18, going = "好地") {
  const venue = race.venue || "HV";
  const course = race.course || "C+3";
  const distance = Number(race.distance || 1650);
  const isLong = distance >= 1600;
  const track = HKJC_DATA.tracks[venue] || HKJC_DATA.tracks.HV;
  const stdTime = track.standard_times_sec[String(distance)] ?? null;
  const drawTable =
    HKJC_DATA.draw_top4_pct[`${venue}_${course}_${distance}`] ||
    HKJC_DATA.draw_top4_pct[`${venue}_TURF_${distance}`] ||
    HKJC_DATA.draw_top4_pct[`${venue}_C+3_${distance}`] ||
    HKJC_DATA.draw_top4_pct["HV_C+3_1650"];
  const wind = getWindComponents(venue, windDir, windSpeed);

  const horses = race.horses || [];
  const n = horses.length;
  const avgWeight = horses.reduce((a, h) => a + (h.weight || 125), 0) / Math.max(n, 1);
  const avgRating = horses.reduce((a, h) => a + (h.rating || 50), 0) / Math.max(n, 1);
  const leadersCount = horses.filter(h => h.style === "領放").length;

  const scored = horses.map(h => {
    const recent = Array.isArray(h.recent6) ? h.recent6 : [];
    const recentMargins = Array.isArray(h.recent_margins) ? h.recent_margins : [];
    let formScore = 46;
    if (recent.length > 0) {
      const decay = [1.0, 0.78, 0.6, 0.45, 0.32, 0.22];
      let ws = 0, wt = 0, t4 = 0;
      recent.slice(0, 6).forEach((pos, idx) => {
        let ps = Math.max(5, 100 - (pos - 1) * 9.0);
        if (pos <= 4) { ps += (5 - pos) * 2.5; t4++; }
        ws += Math.min(100, ps) * decay[idx];
        wt += decay[idx];
      });
      const sRank = ws / wt;
      const t4b = (t4 / Math.min(6, recent.length)) * 10;
      if (recentMargins.length > 0) {
        let ms = 0, mt = 0;
        recentMargins.slice(0, 6).forEach((ml, idx) => {
          ms += Math.max(5, 100 - Number(ml) * 11.0) * decay[idx];
          mt += decay[idx];
        });
        formScore = Math.min(100, 0.5 * sRank + 0.5 * (ms / mt) + t4b);
      } else {
        formScore = Math.min(100, sRank * 0.9 + t4b);
      }
    }
    const days = h.days_since;
    if (days != null) {
      if (days > 75) formScore -= 6;
      else if (days < 10) formScore -= 2.5;
    }
    formScore = Math.max(5, Math.min(100, formScore));

    const jInfo = jockeyMap[h.jockey];
    let jockeyScore = 48;
    if (jInfo) {
      const jt4 = jInfo.win + jInfo.second + jInfo.third + jInfo.fourth;
      const ebT4 = ebRate(jt4, jInfo.runs, 0.3, 35);
      const ebW = ebRate(jInfo.win, jInfo.runs, 0.08, 35);
      jockeyScore = Math.max(15, Math.min(98, ((ebT4 - 0.14) / 0.4) * 75 + ebW * 110));
    }

    const cdRate = h.cd_top4_rate != null ? Number(h.cd_top4_rate) : null;
    const sCd = cdRate != null ? 38 + cdRate * 56 : 54;
    const bestSec = parseTimeSec(h.best_time);
    let distScore = sCd;
    if (bestSec != null && stdTime != null) {
      let diff = stdTime - bestSec;
      if (isLong && diff < -1.5) diff = -1.5 + (diff + 1.5) * 0.35;
      const sSpd = Math.max(35, Math.min(95, 66 + diff * (isLong ? 6.0 : 10.0)));
      distScore = cdRate != null ? 0.65 * sCd + 0.35 * sSpd : 0.45 * sCd + 0.55 * sSpd;
    } else {
      if (distance >= 2000) distScore += h.age >= 4 && h.age <= 6 ? 2.5 : -1.5;
      else if (distance <= 1200) distScore += h.age >= 3 && h.age <= 5 ? 2 : -2;
    }
    distScore = Math.max(15, Math.min(98, distScore));

    const style = h.style || "居中";
    const styleToEarly = { 領放: 0.15, 前置: 0.35, 居中: 0.58, 後上: 0.82 };
    const earlyPct = h.true_early_pct != null ? Number(h.true_early_pct) : (styleToEarly[style] ?? 0.5);
    const paceBase = 68 - earlyPct * 28;
    const styleCoeff = { 領放: -0.65, 前置: -0.2, 居中: 0.25, 後上: 0.55 }[style] ?? 0;
    let windDelta = (wind.headwind / 35) * styleCoeff * 10;
    if (leadersCount >= 3 && style === "領放") windDelta -= 4.0;
    else if (leadersCount === 1 && style === "領放" && wind.headwind < 12) windDelta += 4.0;
    if (wind.crosswind >= 18) {
      if (h.draw <= 5) windDelta += 2.5;
      else if (h.draw >= 10) windDelta -= 2.5;
    }
    const windScore = Math.max(20, Math.min(95, paceBase + windDelta));

    const rawDrawPct = drawTable[String(h.draw)];
    let drawScore = 50;
    if (rawDrawPct != null) {
      const eff = distance >= 2000 ? rawDrawPct * 0.78 + 33.3 * 0.22 : rawDrawPct;
      drawScore = Math.max(15, Math.min(98, 50 + (eff - 33.3) * 2.1));
    }

    const wtRel = (h.weight || avgWeight) - avgWeight;
    const rtgRel = (h.rating || avgRating) - avgRating;
    let weightScore = 55 + wtRel * 1.55 + rtgRel * 0.4;
    const bwAbs = Math.abs(h.body_weight_delta || 0);
    if (bwAbs >= 25) weightScore -= 5.0;
    else if (bwAbs <= 10) weightScore += 2.0;
    weightScore = Math.max(18, Math.min(96, weightScore));

    const tInfo = trainerMap[h.trainer];
    let trainerScore = 50;
    if (tInfo) {
      const tt4 = tInfo.win + tInfo.second + tInfo.third + tInfo.fourth;
      const ebT4 = ebRate(tt4, tInfo.runs, 0.3, 40);
      const ebW = ebRate(tInfo.win, tInfo.runs, 0.08, 40);
      trainerScore = Math.max(20, Math.min(96, ((ebT4 - 0.16) / 0.3) * 65 + ebW * 120));
    }

    let ggScore = 52;
    const gear = h.gear || "";
    if (gear.includes("B1") || gear.includes("CP1") || gear.includes("V1")) ggScore += 10;
    else if (gear.includes("B") || gear.includes("CP")) ggScore += 2.5;
    if (gear.includes("TT")) ggScore += 2.5;
    if (h.trump) ggScore += 6;
    if (going === "好至黏地" || going === "黏地") {
      if (style === "領放" || style === "前置") ggScore += 4;
    }
    ggScore = Math.max(15, Math.min(98, ggScore));

    const w = DEFAULT_WEIGHTS;
    const composite =
      Math.round(
        (formScore * w.form +
          jockeyScore * w.jockey +
          distScore * w.distance +
          windScore * w.wind +
          drawScore * w.draw +
          weightScore * w.weight +
          trainerScore * w.trainer +
          ggScore * w.going_gear) *
          10
      ) / 10;

    return { ...h, style, composite };
  });

  // Deterministic Plackett-Luce Monte Carlo (1800 trials) for Win / Place / Top-4 probs
  const trials = 1800;
  const rng = mulberry32(20261223 + distance + Math.round(windSpeed * 10));
  const maxS = Math.max(...scored.map(x => x.composite), 1);
  const strengths = scored.map(x => Math.exp((x.composite - maxS) / 9.0));
  const winCnt = new Array(n).fill(0);
  const plaCnt = new Array(n).fill(0);
  const top4Cnt = new Array(n).fill(0);

  for (let t = 0; t < trials; t++) {
    const remIdx = scored.map((_, i) => i);
    const remW = strengths.slice();
    for (let r = 0; r < Math.min(4, n); r++) {
      let tot = 0;
      for (let i = 0; i < remW.length; i++) tot += remW[i];
      let u = rng() * tot;
      let acc = 0;
      let pick = remIdx.length - 1;
      for (let i = 0; i < remW.length; i++) {
        acc += remW[i];
        if (u <= acc) {
          pick = i;
          break;
        }
      }
      const hi = remIdx.splice(pick, 1)[0];
      remW.splice(pick, 1);
      if (r === 0) winCnt[hi]++;
      if (r < 3) plaCnt[hi]++;
      top4Cnt[hi]++;
    }
  }

  scored.forEach((h, i) => {
    h.winProb = Math.round((winCnt[i] / trials) * 1000) / 10;
    h.placeProb = Math.round((plaCnt[i] / trials) * 1000) / 10;
    h.top4Prob = Math.round((top4Cnt[i] / trials) * 1000) / 10;
  });

  scored.sort((a, b) => b.top4Prob - a.top4Prob || b.composite - a.composite);
  scored.forEach((h, i) => {
    h.predRank = i + 1;
  });

  return { race, wind, rankings: scored };
}

// Sample a full 12-horse finishing order from Plackett-Luce distribution
export function sampleFullFinishOrder(rankings) {
  const maxS = Math.max(...rankings.map(x => x.composite), 1);
  const rem = rankings.map(x => ({
    horse: x,
    w: Math.exp((x.composite - maxS) / 9.5)
  }));
  const order = [];
  while (rem.length > 0) {
    const tot = rem.reduce((a, x) => a + x.w, 0);
    let u = Math.random() * tot;
    let acc = 0;
    let pick = rem.length - 1;
    for (let i = 0; i < rem.length; i++) {
      acc += rem[i].w;
      if (u <= acc) {
        pick = i;
        break;
      }
    }
    order.push(rem.splice(pick, 1)[0].horse);
  }
  return order;
}

export function estimateDividends(rankings, orderNos) {
  const byNo = Object.fromEntries(rankings.map(h => [h.no, h]));
  const pWin = no => Math.max(0.015, (byNo[no]?.winProb || 5) / 100);
  const pPla = no => Math.max(0.06, (byNo[no]?.placeProb || 18) / 100);
  const [r1, r2, r3, r4] = orderNos;
  const r10 = v => Math.max(10.5, Math.round(v * 2) / 2);

  const win = r10((10 * 0.825) / pWin(r1));
  const p1 = r10((10 * 0.825) / pPla(r1));
  const p2 = r10((10 * 0.825) / pPla(r2));
  const p3 = r10((10 * 0.825) / pPla(r3));
  const pQ12 = Math.max(
    0.004,
    pWin(r1) * (pWin(r2) / Math.max(0.15, 1 - pWin(r1))) +
      pWin(r2) * (pWin(r1) / Math.max(0.15, 1 - pWin(r2)))
  );
  const qin = Math.round((10 * 0.825) / pQ12);
  const qp12 = Math.max(12, Math.round((10 * 0.825) / Math.min(0.45, pPla(r1) * pPla(r2) * 0.9)));
  const qp13 = Math.max(12, Math.round((10 * 0.825) / Math.min(0.45, pPla(r1) * pPla(r3) * 0.9)));
  const qp23 = Math.max(12, Math.round((10 * 0.825) / Math.min(0.45, pPla(r2) * pPla(r3) * 0.9)));
  const pOrder =
    pWin(r1) *
    (pWin(r2) / Math.max(0.2, 1 - pWin(r1))) *
    (pWin(r3) / Math.max(0.2, 1 - pWin(r1) - pWin(r2))) *
    (pWin(r4) / Math.max(0.15, 1 - pWin(r1) - pWin(r2) - pWin(r3)));
  const qtt = Math.min(80000, Math.max(180, Math.round((10 * 0.75) / Math.max(0.0001, pOrder))));
  const f4 = Math.min(12000, Math.max(45, Math.round(qtt / 14)));

  return { win, p1, p2, p3, qin, qp12, qp13, qp23, f4, qtt };
}

function nCr(n, r) {
  if (r < 0 || r > n) return 0;
  let res = 1;
  for (let i = 1; i <= r; i++) res = (res * (n - i + 1)) / i;
  return Math.round(res);
}

function nPr(n, r) {
  if (r < 0 || r > n) return 0;
  let res = 1;
  for (let i = 0; i < r; i++) res *= n - i;
  return res;
}

export function parseSelection(pool, rawStr) {
  const s = String(rawStr || "").trim().replace(/，/g, ",");
  if (!s) return { valid: false, error: "請輸入馬號" };
  const toNums = str => [
    ...new Set(
      str
        .split(/[,\s/]+/)
        .map(x => parseInt(x, 10))
        .filter(x => !isNaN(x) && x >= 1 && x <= 14)
    )
  ];

  if (pool === "QTT" && s.includes("-")) {
    const arr = s
      .split("-")
      .map(x => parseInt(x.trim(), 10))
      .filter(x => !isNaN(x) && x >= 1 && x <= 14);
    if (arr.length !== 4 || new Set(arr).size !== 4)
      return { valid: false, error: "四重彩單式需輸入 4 個不重複馬號（如 9-12-1-7）" };
    return { valid: true, mode: "exact", exact: arr, combos: 1, display: arr.join("-"), allNums: arr };
  }

  if (s.includes(">")) {
    const parts = s.split(">");
    if (parts.length !== 2) return { valid: false, error: "膽拖格式請用 1 個「>」，如 9>12,1,7" };
    const bankers = toNums(parts[0]);
    const legs = toNums(parts[1]).filter(x => !bankers.includes(x));
    if (!bankers.length || !legs.length) return { valid: false, error: "膽馬與拖腳不可空白" };
    const allNums = [...bankers, ...legs];
    if (pool === "QIN" || pool === "QP") {
      if (bankers.length !== 1) return { valid: false, error: "連贏/位置Q 膽拖請選 1 匹膽馬" };
      return { valid: true, mode: "banker", bankers, legs, combos: legs.length, display: `${bankers[0]}膽拖${legs.join(",")}`, allNums };
    }
    if (pool === "F4") {
      if (bankers.length > 3) return { valid: false, error: "四連環膽馬最多 3 匹" };
      const need = 4 - bankers.length;
      if (legs.length < need) return { valid: false, error: `四連環至少需 ${need} 匹拖腳` };
      return { valid: true, mode: "banker", bankers, legs, combos: nCr(legs.length, need), display: `${bankers.join(",")}膽拖${legs.join(",")}`, allNums };
    }
    if (pool === "QTT") {
      if (bankers.length !== 1 || legs.length < 3) return { valid: false, error: "四重彩膽拖需 1 膽配最少 3 腳" };
      return { valid: true, mode: "banker", bankers, legs, combos: nCr(legs.length, 3) * 24, display: `${bankers[0]}膽拖${legs.join(",")}全保`, allNums };
    }
    return { valid: false, error: "獨贏/位置請直接輸入馬號" };
  }

  const nums = toNums(s);
  if (!nums.length) return { valid: false, error: "無效馬號" };
  if (pool === "WIN" || pool === "PLA")
    return { valid: true, mode: "box", nums, combos: nums.length, display: nums.join(","), allNums: nums };
  if (pool === "QIN" || pool === "QP") {
    if (nums.length < 2) return { valid: false, error: "連贏/位置Q 最少選 2 匹" };
    return { valid: true, mode: "box", nums, combos: nCr(nums.length, 2), display: nums.join(","), allNums: nums };
  }
  if (pool === "F4") {
    if (nums.length < 4) return { valid: false, error: "四連環最少選 4 匹" };
    return { valid: true, mode: "box", nums, combos: nCr(nums.length, 4), display: nums.join(","), allNums: nums };
  }
  if (pool === "QTT") {
    if (nums.length < 4) return { valid: false, error: "四重彩複式最少選 4 匹" };
    return { valid: true, mode: "box", nums, combos: nPr(nums.length, 4), display: `${nums.join(",")}複式`, allNums: nums };
  }
  return { valid: false, error: "不支援彩池" };
}

export function evaluateTicket(bet, orderNos, divs) {
  const [r1, r2, r3, r4] = orderNos;
  const top4 = [r1, r2, r3, r4];
  const sel = bet.parsed;
  const unitRatio = bet.stake / Math.max(1, bet.combos) / 10;
  let totalDivPer10 = 0;

  if (bet.pool === "WIN") {
    if (sel.nums.includes(r1)) totalDivPer10 += divs.win || 0;
  } else if (bet.pool === "PLA") {
    if (sel.nums.includes(r1)) totalDivPer10 += divs.p1 || 0;
    if (sel.nums.includes(r2)) totalDivPer10 += divs.p2 || 0;
    if (sel.nums.includes(r3)) totalDivPer10 += divs.p3 || 0;
  } else if (bet.pool === "QIN") {
    const hasPair = (a, b) =>
      sel.mode === "banker"
        ? (sel.bankers[0] === a && sel.legs.includes(b)) || (sel.bankers[0] === b && sel.legs.includes(a))
        : sel.nums.includes(a) && sel.nums.includes(b);
    if (hasPair(r1, r2)) totalDivPer10 += divs.qin || 0;
  } else if (bet.pool === "QP") {
    const hasPair = (a, b) =>
      sel.mode === "banker"
        ? (sel.bankers[0] === a && sel.legs.includes(b)) || (sel.bankers[0] === b && sel.legs.includes(a))
        : sel.nums.includes(a) && sel.nums.includes(b);
    if (hasPair(r1, r2)) totalDivPer10 += divs.qp12 || 0;
    if (hasPair(r1, r3)) totalDivPer10 += divs.qp13 || 0;
    if (hasPair(r2, r3)) totalDivPer10 += divs.qp23 || 0;
  } else if (bet.pool === "F4") {
    const covered =
      sel.mode === "banker"
        ? sel.bankers.every(b => top4.includes(b)) && top4.every(x => sel.bankers.includes(x) || sel.legs.includes(x))
        : top4.every(x => sel.nums.includes(x));
    if (covered) totalDivPer10 += divs.f4 || 0;
  } else if (bet.pool === "QTT") {
    let covered = false;
    if (sel.mode === "exact") {
      covered = sel.exact[0] === r1 && sel.exact[1] === r2 && sel.exact[2] === r3 && sel.exact[3] === r4;
    } else if (sel.mode === "banker") {
      covered = top4.includes(sel.bankers[0]) && top4.every(x => x === sel.bankers[0] || sel.legs.includes(x));
    } else {
      covered = top4.every(x => sel.nums.includes(x));
    }
    if (covered) totalDivPer10 += divs.qtt || 0;
  }

  const payout = Math.round(totalDivPer10 * unitRatio * 10) / 10;
  return { won: payout > 0, payout, net: Math.round((payout - bet.stake) * 10) / 10 };
}
