#!/usr/bin/env node
// Injects a standalone dark/light theme into the downloadable HTML apps.
// In the Antigravity viewer, the host supplies the --background/--card/... theme tokens.
// When the files are opened directly from disk (file://), those tokens are undefined,
// so the pages render plain white. This adds default dark tokens + a toggle button.
// Idempotent: re-running replaces the previously injected block.
const fs = require("fs");
const path = require("path");

const FILES = ["index.html", "hkjc_arcade_betslip.html", "hkjc_triple_trio_ev.html", "hkjc_3d_racing_game.html", "prediction_log.html", "tipsters.html"];

const STYLE = `<!--THEME-START--><style id="standalone-theme">
:root, html.theme-dark {
  color-scheme: dark;
  --background:#0b1120; --foreground:#e5e7eb; --card:#111827; --content:#1f2937;
  --border:#334155; --muted-foreground:#94a3b8; --primary:#38bdf8; --primary-foreground:#0b1120;
  --secondary:#a78bfa; --secondary-foreground:#0b1120; --accent:#f472b6;
  --success:#22c55e; --warning:#f59e0b; --error:#ef4444;
  --chart-1:#38bdf8; --chart-2:#22c55e; --chart-3:#f59e0b; --chart-4:#a78bfa; --chart-5:#f472b6; --chart-6:#2dd4bf;
}
html.theme-light {
  color-scheme: light;
  --background:#f8fafc; --foreground:#0f172a; --card:#ffffff; --content:#f1f5f9;
  --border:#cbd5e1; --muted-foreground:#475569; --primary:#0284c7; --primary-foreground:#ffffff;
  --secondary:#7c3aed; --secondary-foreground:#ffffff; --accent:#db2777;
  --success:#16a34a; --warning:#d97706; --error:#dc2626;
  --chart-1:#0284c7; --chart-2:#16a34a; --chart-3:#d97706; --chart-4:#7c3aed; --chart-5:#db2777; --chart-6:#0d9488;
}
html, body { background-color: var(--background); color: var(--foreground); }
#themeToggleBtn { position:fixed; right:14px; bottom:14px; z-index:99999; padding:8px 14px; border-radius:999px;
  border:1px solid var(--border); background:var(--card); color:var(--foreground); font-size:14px; font-weight:700;
  cursor:pointer; box-shadow:0 4px 14px rgba(0,0,0,.35); }
</style>
<script>(function(){var t=localStorage.getItem("hkjc_theme")||"dark";document.documentElement.classList.add("theme-"+t);})();</script><!--THEME-END-->`;

const BUTTON = `<!--THEMEBTN-START--><button id="themeToggleBtn" type="button"></button>
<script>(function(){var b=document.getElementById("themeToggleBtn"),h=document.documentElement;
function cur(){return h.classList.contains("theme-light")?"light":"dark";}
function paint(){b.textContent=cur()==="dark"?"☀️ 淺色":"🌙 深色";}
b.addEventListener("click",function(){var n=cur()==="dark"?"light":"dark";h.classList.remove("theme-dark","theme-light");h.classList.add("theme-"+n);localStorage.setItem("hkjc_theme",n);paint();});
paint();})();</script><!--THEMEBTN-END-->`;

const dir = process.argv[2] || __dirname;
for (const f of FILES) {
  const p = path.join(dir, f);
  if (!fs.existsSync(p)) { console.log("skip (missing):", f); continue; }
  let html = fs.readFileSync(p, "utf8");
  html = html.replace(/<!--THEME-START-->[\s\S]*?<!--THEME-END-->/g, "").replace(/<!--THEMEBTN-START-->[\s\S]*?<!--THEMEBTN-END-->/g, "");
  html = html.replace(/<\/head>/i, STYLE + "\n</head>");
  const idx = html.toLowerCase().lastIndexOf("</body>");
  html = html.slice(0, idx) + BUTTON + "\n" + html.slice(idx);
  fs.writeFileSync(p, html);
  console.log("themed:", f);
}
