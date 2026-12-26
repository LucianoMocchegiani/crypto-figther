import * as fs from "fs";
import { randomBytes } from "crypto";
import { artifactArt, deriveArtifactAttributes } from "../src/artifact-attributes";

const card = (svg: string, label: string) =>
  `<div class=card>${svg}<pre>${label}</pre></div>`;

const cells: string[] = [];
for (let i = 0; i < 24; i += 1) {
  const a = deriveArtifactAttributes(randomBytes(32).toString("hex"));
  const label = `${a.slot} / ${a.form}\n${JSON.stringify(a.stats)}\n${a.ability ? a.ability.name + " " + a.ability.tier : "no ability"}`;
  cells.push(card(artifactArt(a), label));
  console.log(i, a.slot, a.form, JSON.stringify(a.stats), a.ability?.name ?? "-");
}

const real = deriveArtifactAttributes("1660cae8fbb054509b52d2d39798e1502163b73e951457ee63f2c5913f666e89");
const html = `<html><body style="background:#111;color:#9fb8bf;font-family:monospace">
<h2 style="color:#fff">real · seed 1660cae8…</h2>
${card(artifactArt(real), `${real.slot} / ${real.form} · ${real.ability?.name} ${real.ability?.tier}`)}
<h2 style="color:#fff">24 semillas al azar</h2>
${cells.join("")}
<style>.card{display:inline-block;margin:8px;text-align:center}pre{font-size:10px;white-space:pre-wrap;width:256px}svg{border:1px solid #333}</style>
</body></html>`;
fs.writeFileSync("art/gallery.html", html);
console.log("ok", html.length);
