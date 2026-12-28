import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rollup } from "rollup";
import { nodeResolve } from "@rollup/plugin-node-resolve";
import { minify } from "terser";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_OUT = path.resolve(ROOT, "../hkjc_3d_racing_game.html");
const ARTIFACT_OUT =
  "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/ea21a2ed-6dda-4eae-96e9-0b03660a950b/hkjc_3d_racing_game.html";

// Minimal Rollup plugin to import JSON cleanly
function jsonPlugin() {
  return {
    name: "inline-json",
    transform(code, id) {
      if (!id.endsWith(".json")) return null;
      return { code: `export default ${code};`, map: { mappings: "" } };
    }
  };
}

async function build() {
  console.log("Bundling Three.js + 3D Racing Game with Rollup...");
  const bundle = await rollup({
    input: path.join(ROOT, "src/main.js"),
    plugins: [jsonPlugin(), nodeResolve()],
    treeshake: true
  });
  const { output } = await bundle.generate({ format: "iife", name: "HKJC3DGame" });
  await bundle.close();

  console.log("Minifying bundle with Terser...");
  const min = await minify(output[0].code, { compress: true, mangle: true });
  if (!min.code) throw new Error("Terser minification failed");

  const template = fs.readFileSync(path.join(ROOT, "src/template.html"), "utf8");
  const finalHtml = template.replace("<!-- __INLINE_THREE_GAME_BUNDLE__ -->", () => `<script>${min.code}</script>`);

  fs.writeFileSync(WORKSPACE_OUT, finalHtml, "utf8");
  if (fs.existsSync(path.dirname(ARTIFACT_OUT))) {
    fs.writeFileSync(ARTIFACT_OUT, finalHtml, "utf8");
  }
  console.log(
    `Built successfully! Bundle JS: ${(min.code.length / 1024).toFixed(1)} KB | Total HTML: ${(finalHtml.length / 1024).toFixed(1)} KB`
  );
}

build().catch(err => {
  console.error(err);
  process.exit(1);
});
