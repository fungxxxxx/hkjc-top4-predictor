import {
  HKJC_DATA,
  WIND_DIRS,
  POOL_LABELS,
  scoreRace,
  sampleFullFinishOrder,
  estimateDividends,
  parseSelection,
  evaluateTicket
} from "./engine.js";
import { RaceAudio } from "./audio.js";
import { HappyValley3DScene } from "./scene3d.js";

const SIM_STORAGE_KEY = "hkjc_paper_sim_v1";

const game = {
  raceIdx: 0,
  windDir: "NE",
  windSpeed: 18,
  speedMult: 1,
  autoSlowMo: true,
  cameraMode: "broadcast",
  currentAnalysis: null,
  activeOrder: null,
  simState: {
    initialBankroll: 1000,
    bets: [],
    results: {}
  },
  commentaryStage: 0,
  lastFrameTime: 0,
  lastJumbotronTick: 0,
  chaosTargetNo: null,
  danmakuTimer: 1.5
};

const audio = new RaceAudio();
let scene3d = null;

function loadSim() {
  try {
    const raw = localStorage.getItem(SIM_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p.initialBankroll === "number" && Array.isArray(p.bets)) {
        game.simState = { initialBankroll: p.initialBankroll, bets: p.bets, results: p.results || {} };
      }
    }
  } catch (_) {}
}

function saveSim() {
  try {
    localStorage.setItem(SIM_STORAGE_KEY, JSON.stringify(game.simState));
  } catch (_) {}
}

function getRace() {
  return HKJC_DATA.races[game.raceIdx] || HKJC_DATA.races[0];
}

function getSimMetrics() {
  let pendingStake = 0;
  let settledStake = 0;
  let settledPayout = 0;
  let settledCount = 0;
  let wonCount = 0;
  game.simState.bets.forEach(b => {
    if (b.status === "pending") pendingStake += b.stake;
    else {
      settledCount++;
      settledStake += b.stake;
      settledPayout += b.payout || 0;
      if (b.payout > 0) wonCount++;
    }
  });
  const netPnl = Math.round((settledPayout - settledStake) * 10) / 10;
  const available = Math.round((game.simState.initialBankroll - pendingStake + netPnl) * 10) / 10;
  const roi = settledStake > 0 ? Math.round((netPnl / settledStake) * 1000) / 10 : 0;
  return { pendingStake, settledStake, settledPayout, settledCount, wonCount, netPnl, available, roi };
}

function getActiveBetHorseNos() {
  const rid = getRace().id;
  const set = new Set();
  game.simState.bets
    .filter(b => b.raceId === rid && b.status === "pending")
    .forEach(b => {
      const nums = b.parsed?.allNums || b.parsed?.nums || [];
      nums.forEach(n => set.add(n));
    });
  return set;
}

function setCommentary(text) {
  const el = document.getElementById("hudCommentary");
  if (el) el.textContent = text;
}

function updateTopBarAndLedger() {
  const m = getSimMetrics();
  const pnlSign = m.netPnl >= 0 ? "+" : "";
  document.getElementById("hudBalance").textContent = `HK$${m.available.toFixed(1)}`;
  const pnlEl = document.getElementById("hudPnl");
  pnlEl.textContent = `${pnlSign}HK$${m.netPnl.toFixed(1)} (${m.roi >= 0 ? "+" : ""}${m.roi.toFixed(1)}%)`;
  pnlEl.style.color = m.netPnl > 0 ? "var(--success)" : m.netPnl < 0 ? "var(--error)" : "var(--foreground)";

  // Pending tickets on current race
  const rid = getRace().id;
  const pendingCur = game.simState.bets.filter(b => b.raceId === rid && b.status === "pending");
  const pendEl = document.getElementById("pendingTicketsList");
  if (!pendingCur.length) {
    pendEl.innerHTML = `<div class="text-xs text-[var(--muted-foreground)] py-1">本場未有模擬飛（可直接一鍵跟模型落飛，或直接按「開閘跑馬」純觀賽）。</div>`;
  } else {
    pendEl.innerHTML = pendingCur
      .map(
        b => `
      <div class="flex items-center justify-between gap-2 text-xs bg-[var(--content)] border border-[var(--border)] rounded-lg px-2.5 py-1.5">
        <div class="truncate">
          <span class="font-semibold text-[var(--primary)]">${POOL_LABELS[b.pool] || b.pool}</span>
          <span class="font-mono ml-1">${b.parsed.display}</span>
          <span class="text-[var(--muted-foreground)] ml-1">(${b.combos}注)</span>
        </div>
        <div class="flex items-center gap-2 shrink-0 font-mono">
          <span class="font-bold">HK$${b.stake}</span>
          <button data-cancel="${b.id}" class="cancel-bet text-[var(--error)] hover:underline cursor-pointer">退飛</button>
        </div>
      </div>`
      )
      .join("");
    pendEl.querySelectorAll(".cancel-bet").forEach(btn => {
      btn.addEventListener("click", () => {
        if (scene3d && scene3d.racePhase === "racing") return;
        game.simState.bets = game.simState.bets.filter(x => x.id !== btn.dataset.cancel);
        saveSim();
        if (scene3d) scene3d.highlightBetHorses(getActiveBetHorseNos());
        updateTopBarAndLedger();
      });
    });
  }

  // Ledger history (latest 15 bets)
  const tbody = document.getElementById("gameLedgerBody");
  if (!game.simState.bets.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-5 text-center text-[var(--muted-foreground)]">尚無投注與賽後結算紀錄。請先落模擬飛再按「開閘跑馬」！</td></tr>`;
  } else {
    tbody.innerHTML = game.simState.bets
      .slice(0, 20)
      .map(b => {
        const resTxt = b.resultOrder ? b.resultOrder.join("-") : "—";
        const badge =
          b.status === "pending"
            ? `<span class="px-1.5 py-0.5 rounded bg-[var(--content)] border border-[var(--border)] text-[var(--muted-foreground)]">待開跑</span>`
            : b.payout > 0
            ? `<span class="px-1.5 py-0.5 rounded font-semibold" style="background-color:color-mix(in srgb, var(--success) 18%, transparent); color:var(--success);">命中</span>`
            : `<span class="px-1.5 py-0.5 rounded" style="background-color:color-mix(in srgb, var(--error) 14%, transparent); color:var(--error);">未中</span>`;
        const netCol = b.net > 0 ? "var(--success)" : b.net < 0 ? "var(--error)" : "var(--muted-foreground)";
        return `
        <tr>
          <td class="py-2 px-2.5">${b.raceLabel} <span class="text-[var(--muted-foreground)] font-mono ml-1">${b.time}</span></td>
          <td class="py-2 px-2"><span class="font-semibold text-[var(--primary)]">${POOL_LABELS[b.pool] || b.pool}</span> <span class="font-mono">${b.parsed.display}</span></td>
          <td class="py-2 px-2 text-right font-mono">HK$${b.stake}</td>
          <td class="py-2 px-2 text-center font-mono">${resTxt}</td>
          <td class="py-2 px-2 text-center">${badge}</td>
          <td class="py-2 px-2 text-right font-mono">${b.status === "settled" ? `HK$${b.payout.toFixed(1)}` : "—"}</td>
          <td class="py-2 px-2.5 text-right font-mono font-bold" style="color:${netCol};">${b.status === "settled" ? `${b.net >= 0 ? "+" : ""}HK$${b.net.toFixed(1)}` : "—"}</td>
        </tr>`;
      })
      .join("");
  }
}

function placeBet(pool, rawSel, stake, silent = false) {
  if (scene3d && scene3d.racePhase === "racing") return false;
  const parsed = parseSelection(pool, rawSel);
  const msg = document.getElementById("betStatusMsg");
  if (!parsed.valid) {
    if (!silent) msg.innerHTML = `<span style="color:var(--error);">${parsed.error}</span>`;
    return false;
  }
  const amt = Math.round(Number(stake) * 10) / 10;
  const m = getSimMetrics();
  if (isNaN(amt) || amt < 10) {
    if (!silent) msg.innerHTML = `<span style="color:var(--error);">最低注額為 HK$10</span>`;
    return false;
  }
  if (amt > m.available) {
    if (!silent) msg.innerHTML = `<span style="color:var(--error);">虛擬餘額不足（剩餘 HK$${m.available}）</span>`;
    return false;
  }
  const race = getRace();
  const now = new Date();
  const ts = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
  game.simState.bets.unshift({
    id: "G_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    time: ts,
    raceId: race.id,
    raceLabel: `第${race.race_no}場 ${race.distance}m`,
    pool,
    rawSel,
    parsed,
    combos: parsed.combos,
    stake: amt,
    status: "pending",
    resultOrder: null,
    payout: 0,
    net: 0
  });
  saveSim();
  if (scene3d) scene3d.highlightBetHorses(getActiveBetHorseNos());
  if (!silent) {
    msg.innerHTML = `<span style="color:var(--success);">已落飛：${POOL_LABELS[pool]} ${parsed.display} (HK$${amt}) · 3D 場內已標記金色光圈！</span>`;
  }
  updateTopBarAndLedger();
  return true;
}

function renderModelTop4Strip() {
  const r = game.currentAnalysis.rankings;
  const wrap = document.getElementById("modelTop4Strip");
  wrap.innerHTML = r
    .slice(0, 4)
    .map(
      (h, i) => `
    <div class="bg-[var(--content)] border border-[var(--border)] rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs">
      <div class="truncate">
        <span class="font-mono font-bold text-[var(--primary)] mr-1">#${i + 1}</span>
        <strong>${h.no}號 ${h.name}</strong>
        <span class="text-[var(--muted-foreground)] ml-1">${h.jockey} · ${h.style}</span>
      </div>
      <span class="font-mono font-semibold shrink-0">${h.top4Prob}%</span>
    </div>`
    )
    .join("");
}

function updateLiveOrderHud(liveOrder, betSet) {
  const el = document.getElementById("hudLiveOrder");
  if (!liveOrder || !liveOrder.length) {
    el.innerHTML = `<div class="text-xs text-slate-300">準備入閘中...</div>`;
    return;
  }
  el.innerHTML = liveOrder
    .slice(0, 6)
    .map((a, idx) => {
      const isMine = betSet.has(a.horse.no);
      return `
      <div class="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded ${
        isMine ? "bg-amber-400/25 border border-amber-400/70 text-amber-200 font-bold" : "bg-slate-900/65 text-slate-100"
      }">
        <div class="flex items-center gap-1.5 truncate">
          <span class="font-mono w-4 text-center font-bold ${idx === 0 ? "text-amber-300" : "text-slate-400"}">${idx + 1}</span>
          <span class="inline-block w-2.5 h-2.5 rounded-full shrink-0" style="background:${a.silk.body};"></span>
          <span class="truncate">${a.horse.no}號 ${a.horse.name}</span>
        </div>
        <span class="text-xs text-slate-300 shrink-0">${isMine ? "★" : a.horse.style}</span>
      </div>`;
    })
    .join("");
}

function loadCurrentRaceInto3D() {
  const race = getRace();
  game.currentAnalysis = scoreRace(race, game.windDir, game.windSpeed, "好地");
  const wObj = WIND_DIRS.find(d => d.code === game.windDir) || WIND_DIRS[1];

  document.getElementById("hudRaceTitle").textContent = `${race.name} · ${race.distance}米 (${race.class})`;
  const hw = game.currentAnalysis.wind.headwind;
  const wKind = game.windSpeed < 4 ? "微風" : hw >= 7 ? `直路逆風 ${hw.toFixed(0)}km/h` : hw <= -7 ? `直路順風 ${Math.abs(hw).toFixed(0)}km/h` : `側風 ${game.currentAnalysis.wind.crosswind.toFixed(0)}km/h`;
  document.getElementById("hudWindPill").textContent = `${wObj.label}風 · ${wKind}`;
  document.getElementById("hudDistRemain").textContent = `距離終點：${race.distance}m`;
  document.getElementById("hudClock").textContent = "00:00.0";
  document.getElementById("hudSlowMoBadge").classList.add("hidden");
  document.getElementById("resultOverlay").classList.add("hidden");

  // Pre-fill default bet selection with #1 banker + #2..4 legs
  const r = game.currentAnalysis.rankings;
  document.getElementById("selManual").value = `${r[0].no}>${r[1].no},${r[2].no},${r[3].no}`;

  // Populate sniper target selector with current race horses
  game.chaosTargetNo = null;
  const tgtSel = document.getElementById("selChaosTarget");
  if (tgtSel) {
    const byNo = [...r].sort((a, b) => a.no - b.no);
    tgtSel.innerHTML = `<option value="">🎯 隨機目標</option>` + byNo.map(h => `<option value="${h.no}">🎯 ${h.no}號 ${h.name}</option>`).join("");
  }

  renderModelTop4Strip();
  const betSet = getActiveBetHorseNos();
  if (scene3d) {
    scene3d.setWind(wObj.deg, game.windSpeed);
    scene3d.setupRace(race, r, betSet);
  }
  updateLiveOrderHud([], betSet);
  setCommentary(`跑馬地夜賽 ${race.name}（${race.distance}米）12 匹賽駒已入閘，模型首選 ${r[0].no}號「${r[0].name}」（頭4率 ${r[0].top4Prob}%）。請落模擬飛或按「開閘跑馬」！`);
  updateTopBarAndLedger();

  const btnStart = document.getElementById("btnStartRace");
  btnStart.disabled = false;
  btnStart.textContent = "開閘跑馬！";
}

function startTheRace() {
  if (!scene3d || scene3d.racePhase === "racing") return;
  const race = getRace();
  document.getElementById("resultOverlay").classList.add("hidden");
  const finishOrder = sampleFullFinishOrder(game.currentAnalysis.rankings);
  game.activeOrder = finishOrder;
  game.commentaryStage = 0;

  audio.playGateBell();
  audio.startAmbience();
  scene3d.startRace(finishOrder, game.currentAnalysis.wind.headwind);

  const btnStart = document.getElementById("btnStartRace");
  btnStart.disabled = true;
  btnStart.textContent = "賽事進行中...";
  setCommentary(`噹！閘門打開！${race.name} 正式開跑，各駒爭搶靚位！`);
}

let chatEnabled = true;
const CHAT_NAMES = [
  { name: "阿強", color: "#38bdf8" },
  { name: "茶餐廳表哥", color: "#fbbf24" },
  { name: "投注站阿叔", color: "#4ade80" },
  { name: "旺角小美", color: "#f472b6" },
  { name: "跑馬地貓奴", color: "#c084fc" },
  { name: "九龍車神", color: "#fb923c" },
  { name: "大埔阿婆", color: "#facc15" },
  { name: "中環打工仔", color: "#67e8f9" }
];
const DANMAKU_IDLE = [
  "衝呀！！唔好停呀！！",
  "騎師跑得快過隻馬😂",
  "邊個掟我杯珍珠奶茶！？",
  "快啲啦我買咗成間屋呀🏠",
  "前面嗰隻係咪發緊夢",
  "後面嗰隻準備爆冷啦！",
  "哇呢場好睇過睇波🤣",
  "馬房今日加餸靠你啦！",
  "頂住呀千祈唔好踩蕉皮！"
];
const DANMAKU_BY_EVENT = {
  trash: ["邊個咁冇公德心掟垃圾！", "正中頭頂笑死我🤣🤣", "連個椰菜都飛埋出嚟！"],
  lightning: ["哇變咗爆炸頭啦！！⚡", "雷神降世劈到佢震晒！", "個髮型好型呀爆炸頭！"],
  backwards: ["喂！方向錯咗呀！！", "跳緊 Moonwalk 呀？⏪", "倒車請注意 beep beep！"],
  jockey_fall: ["騎師：等等我呀隻衰馬！！", "人馬分離創紀錄🤣", "騎師自己跑仲快！"],
  trap_banana: ["轉咗三個圈頭暈未🍌", "馬場版瑪利歐賽車！"],
  trap_spring: ["飛上太空啦🚀BOING！", "呢個彈簧咁勁嘅！！"],
  trap_mud: ["成身泥變咗泥鴨啦💦", "今日場地嚴重爛地！"],
  trap_drop: ["邊個空投陷阱好陰濕！", "小心前面有伏呀！"]
};

function appendChatMessage(text, opts = {}) {
  const list = document.getElementById("chatMessages");
  if (!list) return;
  const now = new Date();
  const ts = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
  const isMe = !!opts.isMe;
  const isEvent = !!opts.isEvent;
  const who = opts.sender || CHAT_NAMES[Math.floor(Math.random() * CHAT_NAMES.length)];

  const row = document.createElement("div");
  row.className = isEvent
    ? "flex items-baseline gap-2 px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/35 text-xs"
    : isMe
    ? "flex items-baseline gap-2 px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/35 text-xs"
    : "flex items-baseline gap-2 px-2.5 py-1 rounded-lg bg-[var(--content)] text-xs";

  const timeSpan = document.createElement("span");
  timeSpan.className = "font-mono text-[10px] text-[var(--muted-foreground)] shrink-0";
  timeSpan.textContent = ts;

  const nameSpan = document.createElement("span");
  nameSpan.className = "font-bold shrink-0";
  nameSpan.style.color = isMe ? "#38bdf8" : isEvent ? "#f59e0b" : who.color;
  nameSpan.textContent = isMe ? "你" : isEvent ? "📢 實況" : who.name;

  const msgSpan = document.createElement("span");
  msgSpan.className = "break-words text-[var(--foreground)]";
  msgSpan.textContent = text;

  row.appendChild(timeSpan);
  row.appendChild(nameSpan);
  row.appendChild(msgSpan);
  list.appendChild(row);

  // Keep latest 40 messages so scrolling stays snappy
  while (list.children.length > 40) {
    list.removeChild(list.firstChild);
  }
  list.scrollTop = list.scrollHeight;
}

function spawnDanmaku(text, forceColor = null) {
  if (!chatEnabled) return;
  appendChatMessage(text, { isEvent: forceColor === "text-amber-300" || forceColor === "text-pink-300" });
}

let _toastTimer = null;
function showChaosToast(text) {
  const el = document.getElementById("chaosToast");
  if (!el) return;
  el.textContent = text;
  el.classList.remove("hidden");
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.add("hidden"), 2000);
}

function handleChaosEvent(type, payload = {}) {
  const h = payload.horse;
  const hName = h ? `${h.no}號「${h.name}」` : "領放馬";
  const pool = DANMAKU_BY_EVENT[type];
  if (pool && pool.length) {
    spawnDanmaku(pool[Math.floor(Math.random() * pool.length)], "text-amber-300");
  }
  if (type === "trash") {
    audio.playThrowTrash();
    const msg = `🗑️ 觀眾掟垃圾！飛向 ${hName}！`;
    showChaosToast(msg);
    setCommentary(`哎呀！看台有觀眾掟香蕉皮同汽水罐落嚟，正中 ${hName} 頭頂呀！`);
  } else if (type === "lightning") {
    audio.playThunder();
    const msg = `⚡ 轟隆！打雷劈中 ${hName}！變爆炸頭！`;
    showChaosToast(msg);
    setCommentary(`嘩！天上突然打雷！閃電劈中 ${hName}，電到佢成身震晒，仲爆出個爆炸頭直至衝線呀！`);
  } else if (type === "backwards") {
    audio.playBackwardsBeep();
    const msg = `⏪ ${hName} 倒後行！`;
    showChaosToast(msg);
    setCommentary(`乜搞呀！！${hName} 突然發神經向後跑跳 Moonwalk 呀！！`);
  } else if (type === "jockey_fall") {
    audio.playJockeyFall();
    const msg = `🤣 騎師跌咗落馬！`;
    showChaosToast(msg);
    setCommentary(`唔好呀！！${hName} 嘅騎師飛咗落馬，而家喺後面狂奔追緊隻馬呀！！`);
  } else if (type === "trap_banana") {
    audio.playBananaSlip();
    const msg = `🍌 ${hName} 踩中香蕉皮！`;
    showChaosToast(msg);
    setCommentary(`哎呀！${hName} 踩中跑道香蕉皮，原地轉咗三個圈呀！`);
  } else if (type === "trap_spring") {
    audio.playBoing();
    const msg = `🚀 ${hName} 踩中彈簧飛天！`;
    showChaosToast(msg);
    setCommentary(`BOING～！！${hName} 踩中彈簧跳板，成隻飛上天衝前咗一大截！！`);
  } else if (type === "trap_mud") {
    audio.playMudSplash();
    const msg = `💦 ${hName} 踩入泥漿水氹！`;
    showChaosToast(msg);
    setCommentary(`噗嗤！${hName} 踩中跑道泥漿水氹，全身泥漿減速啦！`);
  } else if (type === "trap_drop") {
    audio.playThrowTrash();
    const msg = `🪤 前方空投 3 個陷阱！`;
    showChaosToast(msg);
    setCommentary(`小心呀！跑道前面突然空投咗香蕉皮、彈簧跳板同泥漿水氹！`);
  }
}

function handleRaceFinish(finalLiveOrder = null) {
  audio.stopAmbience();
  const race = getRace();
  const orderHorses =
    finalLiveOrder && finalLiveOrder.length >= 4
      ? finalLiveOrder.map(a => a.horse)
      : game.activeOrder;
  const top4 = orderHorses.slice(0, 4);
  const orderNos = top4.map(h => h.no);
  const divs = estimateDividends(game.currentAnalysis.rankings, orderNos);

  // Settle all pending bets on this race automatically!
  const pending = game.simState.bets.filter(b => b.raceId === race.id && b.status === "pending");
  let raceStake = 0;
  let racePayout = 0;
  let wonCount = 0;
  const ticketLines = [];

  pending.forEach(b => {
    const ev = evaluateTicket(b, orderNos, divs);
    b.status = "settled";
    b.resultOrder = orderNos;
    b.payout = ev.payout;
    b.net = ev.net;
    raceStake += b.stake;
    racePayout += ev.payout;
    if (ev.won) wonCount++;
    ticketLines.push({
      label: `${POOL_LABELS[b.pool] || b.pool} ${b.parsed.display}`,
      stake: b.stake,
      payout: ev.payout,
      net: ev.net,
      won: ev.won
    });
  });

  game.simState.results[race.id] = { order: orderNos, divs, time: new Date().toISOString() };
  saveSim();
  updateTopBarAndLedger();

  const raceNet = Math.round((racePayout - raceStake) * 10) / 10;
  if (racePayout > 0) audio.playWinFanfare();
  else audio.playFinishChime();

  scene3d.updateJumbotron(
    `賽果：${orderNos.join(" - ")}`,
    `冠軍 ${top4[0].no}號 ${top4[0].name}`,
    `獨贏 $${divs.win} · 四連環 $${divs.f4}`
  );
  setCommentary(`衝線！頭四名為 ${top4.map((h, i) => `第${i + 1}名 ${h.no}號「${h.name}」`).join("、")}！`);

  // Populate Post-Race Photo-Finish Podium Modal
  document.getElementById("resModalTitle").textContent = `${race.name} · 衝線賽果與結算`;
  document.getElementById("resPodiumCards").innerHTML = top4
    .map(
      (h, i) => `
    <div class="bg-[var(--content)] border border-[var(--border)] rounded-lg p-2.5 text-center space-y-1">
      <div class="text-xs font-bold text-[var(--primary)]">第 ${i + 1} 名</div>
      <div class="text-sm font-bold">${h.no}號 ${h.name}</div>
      <div class="text-xs text-[var(--muted-foreground)]">${h.jockey} · ${h.style}</div>
    </div>`
    )
    .join("");

  document.getElementById("resDivStrip").innerHTML = `
    <span>獨贏：<strong>$${divs.win}</strong></span>
    <span>連贏：<strong>$${divs.qin}</strong></span>
    <span>位置Q(1-2)：<strong>$${divs.qp12}</strong></span>
    <span>四連環：<strong>$${divs.f4}</strong></span>
    <span>四重彩：<strong>$${divs.qtt}</strong></span>
  `;

  const settleBox = document.getElementById("resSettleSummary");
  if (!pending.length) {
    settleBox.innerHTML = `<div class="text-xs text-[var(--muted-foreground)]">本場為純觀賽模式（未落模擬飛）。您可以按「下一場賽事」落飛再戰！</div>`;
  } else {
    const netColor = raceNet >= 0 ? "var(--success)" : "var(--error)";
    settleBox.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
        <span class="text-xs font-semibold">本場共結算 ${pending.length} 注（命中 ${wonCount} 注）</span>
        <span class="text-sm font-mono font-bold" style="color:${netColor};">
          派彩 HK$${racePayout.toFixed(1)} ｜ 淨盈虧 ${raceNet >= 0 ? "+" : ""}HK$${raceNet.toFixed(1)}
        </span>
      </div>
      <div class="space-y-1 pt-1.5 text-xs font-mono">
        ${ticketLines
          .map(
            t => `
          <div class="flex items-center justify-between">
            <span>${t.label} (本金 $${t.stake})</span>
            <span style="color:${t.won ? "var(--success)" : "var(--error)"};">
              ${t.won ? `命中！派彩 HK$${t.payout.toFixed(1)} (+$${t.net.toFixed(1)})` : `未中 (-$${t.stake})`}
            </span>
          </div>`
          )
          .join("")}
      </div>
    `;
  }

  document.getElementById("resultOverlay").classList.remove("hidden");
  const btnStart = document.getElementById("btnStartRace");
  btnStart.disabled = false;
  btnStart.textContent = "再跑一場！";
}

function updateLiveCommentary(progress, liveOrder) {
  if (!liveOrder.length) return;
  const race = getRace();
  const l1 = liveOrder[0].horse;
  const l2 = liveOrder[1]?.horse || l1;
  const hw = game.currentAnalysis.wind.headwind;

  if (progress > 0.22 && game.commentaryStage < 1) {
    game.commentaryStage = 1;
    setCommentary(`過咗早段！${l1.no}號「${l1.name}」搶佔領先位置，${l2.no}號「${l2.name}」緊隨其後！`);
  } else if (progress > 0.55 && game.commentaryStage < 2) {
    game.commentaryStage = 2;
    setCommentary(`準備轉入最後彎位！${l1.no}號「${l1.name}」仍然領放，中後疊馬匹開始發力移出外疊！`);
  } else if (progress > 0.76 && game.commentaryStage < 3) {
    game.commentaryStage = 3;
    const windNote = hw > 8 ? "直路吹起逆風，領放馬考驗耐力！" : hw < -8 ? "順風助推，前領馬勢頭強勁！" : "直路決戰展開！";
    setCommentary(`進入跑馬地最後直路！${windNote} ${l1.no}號「${l1.name}」與 ${l2.no}號「${l2.name}」爭持激烈！`);
  } else if (progress > 0.92 && game.commentaryStage < 4) {
    game.commentaryStage = 4;
    setCommentary(`最後 100 米終點在望！！${l1.no}號「${l1.name}」與 ${l2.no}號「${l2.name}」叮噹馬頭衝線！！`);
  }

  const now = performance.now();
  if (now - game.lastJumbotronTick > 900) {
    game.lastJumbotronTick = now;
    const remM = Math.max(0, Math.round((1 - progress) * race.distance));
    scene3d.updateJumbotron(`${race.name} · 餘 ${remM} 米`, `1st: ${l1.no}號 ${l1.name}`, `2nd: ${l2.no}號 ${l2.name}`);
  }
}

function animate(now) {
  requestAnimationFrame(animate);
  const dt = game.lastFrameTime ? (now - game.lastFrameTime) / 1000 : 0.016;
  game.lastFrameTime = now;
  if (!scene3d) return;

  const info = scene3d.update(dt, game.speedMult, game.autoSlowMo);
  if (scene3d.racePhase === "racing" || info.finished) {
    const race = getRace();
    const remM = Math.max(0, Math.round((1 - info.progress) * race.distance));
    document.getElementById("hudDistRemain").textContent = remM > 0 ? `距離終點：${remM}m` : "已衝過終點！";
    document.getElementById("hudClock").textContent = `00:${scene3d.raceElapsed.toFixed(1).padStart(4, "0")}`;
    document.getElementById("hudSlowMoBadge").classList.toggle("hidden", !info.effectiveSlowMo);

    updateLiveOrderHud(info.liveOrder, getActiveBetHorseNos());
    updateLiveCommentary(info.progress, info.liveOrder);
    audio.updateRaceAmbience(dt, info.progress, info.effectiveSlowMo ? 0.4 : game.speedMult);

    game.danmakuTimer -= dt;
    if (game.danmakuTimer <= 0 && !info.finished) {
      game.danmakuTimer = 1.7 + Math.random() * 1.4;
      spawnDanmaku(DANMAKU_IDLE[Math.floor(Math.random() * DANMAKU_IDLE.length)]);
    }

    if (info.finished) {
      spawnDanmaku("恭喜冠軍跳緊勝利舞🎉🎉🎉", "text-amber-300");
      spawnDanmaku("全場紙碎慶祝啦！！🎊", "text-pink-300");
      handleRaceFinish(info.liveOrder);
    }
  }
}

function initUI() {
  loadSim();

  // Populate 9-race selector
  const raceSel = document.getElementById("selRace");
  raceSel.innerHTML = HKJC_DATA.races
    .map((r, idx) => `<option value="${idx}">第${r.race_no}場 ${r.name.replace(/^第\d+場\s*/, "")} (${r.distance}m ${r.class.slice(0, 3)})</option>`)
    .join("");
  raceSel.addEventListener("change", e => {
    if (scene3d && scene3d.racePhase === "racing") return;
    game.raceIdx = Number(e.target.value);
    loadCurrentRaceInto3D();
  });

  // Wind controls
  const windSel = document.getElementById("selWindDir");
  windSel.innerHTML = WIND_DIRS.map(d => `<option value="${d.code}" ${d.code === "NE" ? "selected" : ""}>${d.label}風 (${d.code})</option>`).join("");
  windSel.addEventListener("change", e => {
    game.windDir = e.target.value;
    if (scene3d && scene3d.racePhase !== "racing") loadCurrentRaceInto3D();
  });
  document.getElementById("selWindSpeed").addEventListener("input", e => {
    game.windSpeed = Number(e.target.value);
    document.getElementById("windSpdVal").textContent = `${game.windSpeed} km/h`;
    if (scene3d) {
      const wObj = WIND_DIRS.find(d => d.code === game.windDir) || WIND_DIRS[1];
      scene3d.setWind(wObj.deg, game.windSpeed);
      if (scene3d.racePhase !== "racing") loadCurrentRaceInto3D();
    }
  });

  // Camera buttons
  document.querySelectorAll(".cam-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      game.cameraMode = btn.dataset.cam;
      document.querySelectorAll(".cam-btn").forEach(b => b.setAttribute("aria-pressed", b.dataset.cam === game.cameraMode));
      if (scene3d) scene3d.setCameraMode(game.cameraMode);
    });
  });

  // Speed toggle & Audio Mute
  document.querySelectorAll(".spd-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      game.speedMult = Number(btn.dataset.spd);
      document.querySelectorAll(".spd-btn").forEach(b => b.setAttribute("aria-pressed", Number(b.dataset.spd) === game.speedMult));
    });
  });

  const btnMute = document.getElementById("btnMute");
  btnMute.addEventListener("click", () => {
    audio.setMuted(!audio.muted);
    btnMute.textContent = audio.muted ? "音效：關" : "音效：開";
  });

  // One-click model bets
  document.getElementById("btnQuickTri").addEventListener("click", () => {
    const r = game.currentAnalysis.rankings;
    const legs = `${r[1].no},${r[2].no},${r[3].no}`;
    const ok1 = placeBet("WIN", `${r[0].no}`, 40, true);
    const ok2 = placeBet("QIN", `${r[0].no}>${legs}`, 30, true);
    const ok3 = placeBet("QP", `${r[0].no}>${legs}`, 30, true);
    document.getElementById("betStatusMsg").innerHTML =
      ok1 && ok2 && ok3
        ? `<span style="color:var(--success);">已落 $100 均衡三角（${r[0].no}號獨贏$40 + 連贏$30 + 位置Q$30）！場內馬匹已亮起金光！</span>`
        : `<span style="color:var(--error);">虛擬餘額不足 HK$100</span>`;
  });

  document.getElementById("btnQuickF4").addEventListener("click", () => {
    const r = game.currentAnalysis.rankings;
    const six = r.slice(0, 6).map(h => h.no).join(",");
    placeBet("F4", six, 100, false);
  });

  document.getElementById("btnPlaceManual").addEventListener("click", () => {
    placeBet(
      document.getElementById("selPool").value,
      document.getElementById("selManual").value,
      document.getElementById("inpStake").value,
      false
    );
  });

  // Start Race / Next Race / Replay / Reset Bankroll
  document.getElementById("btnStartRace").addEventListener("click", startTheRace);
  document.getElementById("btnCloseModalReplay").addEventListener("click", () => {
    loadCurrentRaceInto3D();
  });
  document.getElementById("btnNextRace").addEventListener("click", () => {
    game.raceIdx = (game.raceIdx + 1) % HKJC_DATA.races.length;
    document.getElementById("selRace").value = String(game.raceIdx);
    loadCurrentRaceInto3D();
  });
  document.getElementById("btnResetBankroll").addEventListener("click", () => {
    if (scene3d && scene3d.racePhase === "racing") return;
    game.simState = { initialBankroll: 1000, bets: [], results: {} };
    saveSim();
    loadCurrentRaceInto3D();
    document.getElementById("betStatusMsg").textContent = "已重設虛擬資金為 HK$1,000。";
  });

  // Chaos Party Controls!
  const selChaosTarget = document.getElementById("selChaosTarget");
  selChaosTarget.addEventListener("change", e => {
    const val = e.target.value;
    game.chaosTargetNo = val ? Number(val) : null;
    if (scene3d) scene3d.setTargetHorse(game.chaosTargetNo);
    if (game.chaosTargetNo != null) {
      const h = game.currentAnalysis.rankings.find(x => x.no === game.chaosTargetNo);
      if (h) showChaosToast(`🎯 已鎖定狙擊目標：${h.no}號「${h.name}」`);
    }
  });

  const btnDanmakuToggle = document.getElementById("btnDanmakuToggle");
  btnDanmakuToggle.addEventListener("click", () => {
    chatEnabled = !chatEnabled;
    btnDanmakuToggle.textContent = chatEnabled ? "聊天室：開" : "聊天室：關";
    btnDanmakuToggle.classList.toggle("border-sky-400", chatEnabled);
    btnDanmakuToggle.classList.toggle("bg-sky-400/20", chatEnabled);
    const panel = document.getElementById("chatroomPanel");
    if (panel) panel.classList.toggle("hidden", !chatEnabled);
  });

  const inpChat = document.getElementById("inpChatMsg");
  const btnChatSend = document.getElementById("btnChatSend");
  const sendMyChat = () => {
    if (!inpChat) return;
    const text = inpChat.value.trim();
    if (!text) return;
    appendChatMessage(text, { isMe: true });
    inpChat.value = "";
  };
  if (btnChatSend) btnChatSend.addEventListener("click", sendMyChat);
  if (inpChat) {
    inpChat.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        sendMyChat();
      }
    });
  }
  const btnChatClear = document.getElementById("btnChatClear");
  if (btnChatClear) {
    btnChatClear.addEventListener("click", () => {
      const list = document.getElementById("chatMessages");
      if (list) list.innerHTML = "";
    });
  }

  const btnChaosToggle = document.getElementById("btnChaosToggle");
  btnChaosToggle.addEventListener("click", () => {
    if (!scene3d) return;
    scene3d.setChaosMode(!scene3d.chaosMode);
    btnChaosToggle.textContent = scene3d.chaosMode ? "自動搞怪：開" : "自動搞怪：關";
    btnChaosToggle.classList.toggle("border-amber-400", scene3d.chaosMode);
    btnChaosToggle.classList.toggle("bg-amber-400/20", scene3d.chaosMode);
  });
  document.getElementById("btnTrash").addEventListener("click", () => {
    if (scene3d) scene3d.throwTrash(game.chaosTargetNo);
  });
  document.getElementById("btnLightning").addEventListener("click", () => {
    if (scene3d) scene3d.triggerLightning(game.chaosTargetNo);
  });
  document.getElementById("btnBackwards").addEventListener("click", () => {
    if (scene3d) scene3d.triggerBackwards(game.chaosTargetNo);
  });
  document.getElementById("btnJockeyFall").addEventListener("click", () => {
    if (scene3d) scene3d.triggerJockeyFall(game.chaosTargetNo);
  });
  document.getElementById("btnDropTrap").addEventListener("click", () => {
    if (scene3d) scene3d.dropTrapAhead();
  });

  // Initialize Three.js WebGL Stage
  const stageEl = document.getElementById("stage3d");
  try {
    scene3d = new HappyValley3DScene(stageEl);
    scene3d.onChaosEvent = handleChaosEvent;
    scene3d.onHorseClicked = horse => {
      game.chaosTargetNo = horse.no;
      selChaosTarget.value = String(horse.no);
      showChaosToast(`🎯 已鎖定狙擊目標：${horse.no}號「${horse.name}」`);
    };
    loadCurrentRaceInto3D();
    requestAnimationFrame(animate);
  } catch (err) {
    stageEl.innerHTML = `<div class="p-6 text-center text-sm text-amber-300">WebGL 初始化失敗（${err.message}），請確認瀏覽器已啟用硬體加速。</div>`;
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initUI);
} else {
  initUI();
}
