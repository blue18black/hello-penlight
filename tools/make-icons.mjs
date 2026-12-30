// アプリのアイコン(images/app/)と、LINE などでリンクを送ったときの絵(images/share.jpg)を、ゲームの3Dの客席と手元のペンライトから作る。
// 使い方: npm i --no-save puppeteer-core のあと、 node tools/make-icons.mjs [Chromeの場所]
import { writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const puppeteer = (await import(pathToFileURL(createRequire(join(process.cwd(), "x.js")).resolve("puppeteer-core")).href)).default;
const browser = await puppeteer.launch({ executablePath: process.argv.slice(2).find((a) => !a.startsWith('--')) ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"] });
// 3Dの会場ができるまで出しておく背景。[名前, 幅, 高さ, カメラの正面の位置, 画角, 上下のずらし] は、index.html の placeVenue と live.js の goal に合わせる
for (const [name, width, height, x, fov, dy, touch] of [["wide", 2236, 860, 516, 34, -.12, false], ["mid", 1920, 800, 960, 46, .1, true], ["tall", 960, 1200, 480, 46, .1, true]]) {
  const p = await browser.newPage(); await p.setViewport({ width, height, isMobile: touch, hasTouch: touch }); await p.goto(pathToFileURL(join(root, "index.html")).href); await p.waitForFunction("live3d", { timeout: 60000 });
  const data = await p.evaluate(async (w, h, x, fov, dy) => {
    const L = LIVE, el = L.renderer.domElement; L.renderer.setAnimationLoop(null); L.renderer.setPixelRatio(1); L.shot = [2.6, 1.2, fov, w / 2 - x, dy * h, 0]; L.title(true);
    for (let i = 0; i < 600 && L.frame(0, LIVEST); i++) await new Promise((r) => setTimeout(r)); // 人の形がそろうまで
    L.frame(0, LIVEST); return el.toDataURL("image/jpeg", .74).split(",")[1];
  }, width, height, x, fov, dy);
  await writeFile(join(root, `images/venue-${name}.jpg`), Buffer.from(data, "base64")); await p.close();
}
if (process.argv.includes("--venue")) { await browser.close(); process.exit(); } // 背景だけ作り直す時

const page = await browser.newPage();
await page.setViewport({ width: 1024, height: 1024 });
await page.goto(pathToFileURL(join(root, "index.html")).href);
await page.waitForFunction("live3d", { timeout: 60000 });

await page.addStyleTag({ content: "#plGame .pl-tube{height:480px!important}" });
await page.evaluate(() => { show("game"); plGame.set(COLORS.findIndex((c) => c.h === "#da1884")); }); // ホットピンク
await new Promise((r) => setTimeout(r, 1500));

// zoom=ペンライトの大きさ、tip=先の位置(中心から)、a=かたむき。まるく切られる端末のために、控えめな大きさも作る
const draw = (w, h, zoom, tip, a, title) => page.evaluate(async (w, h, zoom, tip, a, title) => {
  const n = Math.max(w, 1024), m = Math.round(n * h / w);
  const T = await import("three"), L = LIVE, r = L.renderer; r.setAnimationLoop(null); r.setPixelRatio(1); r.setSize(n, m, false); await document.fonts.load('800 100px "M PLUS Rounded 1c"', 'メンカラチェンジ!ハロプロver.');
  L.people.update(0, L.camera);
  const cam = new T.PerspectiveCamera(title ? 22 : 30, n / m, .1, 120); cam.position.set(0, 3, -4); cam.lookAt(1, 4.2, -20); cam.updateMatrixWorld();
  /* 背景は客席。明るくぼかして、主役のペンライトを目立たせる */
  r.clear(); r.render(L.scene, cam);
  const b = document.createElement("canvas"); b.width = n; b.height = m; const y = b.getContext("2d");
  y.filter = "blur(4px) brightness(1.9) saturate(1.5)"; y.drawImage(r.domElement, -12, -12, n + 24, m + 24); y.filter = "none";
  const glow = (x0, y0, r0, col, op) => { const g = y.createRadialGradient(x0, y0, 0, x0, y0, r0); g.addColorStop(0, col); g.addColorStop(1, "transparent"); y.globalCompositeOperation = op; y.fillStyle = g; y.fillRect(0, 0, n, m); };
  glow(n * .7, m * .28, n * .85, "rgba(255,70,190,.75)", "screen"); glow(n * .1, m * .95, n * .8, "rgba(110,60,255,.6)", "screen");
  const pen = L.pens[0], hs = pen.g.parent, c2 = new T.PerspectiveCamera(20, n / m, 100, 6000), len = (pen.y0 + 480) * zoom; c2.position.z = m / 2 / Math.tan(Math.PI / 18);
  if (title) { // 題名。白いふちと影で、にぎやかな背景でも読めるようにする
    y.globalCompositeOperation = "source-over"; y.textAlign = "center"; y.lineJoin = "round";
    for (const [t, x, yy, f] of [["メンカラ", 430, 235, 150], ["チェンジ!", 430, 400, 150], ["ハロプロver.", 430, 520, 74]]) {
      y.font = `800 ${f}px "M PLUS Rounded 1c"`; const l = y.measureText(t).width, g = y.createLinearGradient(x - l / 2, 0, x + l / 2, 0); ["#ff2020", "#ff1f8f", "#ff8a00", "#12b83a", "#0a8fe8", "#8a2bff"].forEach((c, i) => g.addColorStop(i / 5, c));
      y.shadowColor = "rgba(20,0,50,.75)"; y.shadowBlur = 18; y.shadowOffsetY = 6; y.lineWidth = f * .17; y.strokeStyle = "#fff"; y.strokeText(t, x, yy); y.shadowColor = "transparent"; y.fillStyle = g; y.fillText(t, x, yy);
    }
  }
  hs.background = new T.CanvasTexture(b); hs.background.colorSpace = T.SRGBColorSpace;
  pen.lk = null; pen.label("", "", false); pen.u.uC.value.set(1, .16, .6); // 小さくても光って見えるように、少し明るいピンク
  L.pens[1].g.visible = false; pen.g.visible = true; pen.g.rotation.z = -a; pen.g.scale.setScalar(zoom); pen.g.position.set(tip[0] - Math.sin(a) * len, tip[1] - Math.cos(a) * len, 0);
  r.clear(); r.render(hs, c2);
  const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(r.domElement, 0, 0, w, h);
  return c.toDataURL(title ? "image/jpeg" : "image/png", .88).split(",")[1];
}, w, h, zoom, tip, a, title);
const big = [1.6, [335, 425], .6], small = [1.22, [235, 320], .6];
const out = (name, data) => writeFile(join(root, "images", name), Buffer.from(data, "base64"));
for (const [name, size, look] of [["192", 192, big], ["512", 512, big], ["round", 512, small], ["apple", 180, big]]) await out(`app/${name}.png`, await draw(size, size, ...look));
await out("share.jpg", await draw(1200, 630, 1.08, [500, 262], .42, true));
await browser.close();
