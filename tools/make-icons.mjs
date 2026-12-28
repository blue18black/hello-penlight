// アプリのアイコン(images/app/)を、ゲームの3Dの客席と手元のペンライトから作る。
// 使い方: npm i --no-save puppeteer-core のあと、 node tools/make-icons.mjs [Chromeの場所]
import { writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const puppeteer = (await import(pathToFileURL(createRequire(join(process.cwd(), "x.js")).resolve("puppeteer-core")).href)).default;
const browser = await puppeteer.launch({ executablePath: process.argv[2] ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new", args: ["--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"] });
const page = await browser.newPage();
await page.setViewport({ width: 1024, height: 1024 });
await page.goto(pathToFileURL(join(root, "index.html")).href);
await page.waitForFunction("live3d", { timeout: 60000 });
await page.addStyleTag({ content: "#plGame .pl-tube{height:260px!important}" });
await page.evaluate(() => { show("game"); plGame.set(COLORS.findIndex((c) => c.h === "#da1884")); }); // ホットピンク
await new Promise((r) => setTimeout(r, 1500));

// zoom=ペンライトの大きさ、tip=先の位置(中心から)。まるく切られる端末のために、控えめな大きさも作る
const draw = (size, zoom, tip) => page.evaluate(async (size, zoom, tip) => {
  const T = await import("three"), L = LIVE, r = L.renderer; r.setAnimationLoop(null); r.setPixelRatio(1);
  L.people.update(0, L.camera);
  const cam = new T.PerspectiveCamera(30, 1, .1, 120); cam.position.set(0, 3, -4); cam.lookAt(1, 4.2, -20); cam.updateMatrixWorld();
  /* 背景は客席。明るくぼかして、主役のペンライトを目立たせる */
  r.clear(); r.render(L.scene, cam);
  const n = 1024, b = document.createElement("canvas"); b.width = b.height = n; const y = b.getContext("2d");
  y.filter = "blur(4px) brightness(1.9) saturate(1.5)"; y.drawImage(r.domElement, -12, -12, n + 24, n + 24); y.filter = "none";
  const glow = (x0, y0, r0, col, op) => { const g = y.createRadialGradient(x0, y0, 0, x0, y0, r0); g.addColorStop(0, col); g.addColorStop(1, "transparent"); y.globalCompositeOperation = op; y.fillStyle = g; y.fillRect(0, 0, n, n); };
  glow(n * .7, n * .28, n * .85, "rgba(255,70,190,.75)", "screen"); glow(n * .1, n * .95, n * .8, "rgba(110,60,255,.6)", "screen");
  const pen = L.pens[0], hs = pen.g.parent, c2 = new T.PerspectiveCamera(20, 1, 100, 6000), len = (pen.y0 + 260) * zoom, a = .42; c2.position.z = n / 2 / Math.tan(Math.PI / 18);
  hs.background = new T.CanvasTexture(b); hs.background.colorSpace = T.SRGBColorSpace;
  pen.lk = null; pen.label("", "", false); pen.u.uC.value.set(1, .16, .6); // 小さくても光って見えるように、少し明るいピンク
  L.pens[1].g.visible = false; pen.g.visible = true; pen.g.rotation.z = -a; pen.g.scale.setScalar(zoom); pen.g.position.set(tip[0] - Math.sin(a) * len, tip[1] - Math.cos(a) * len, 0);
  r.clear(); r.render(hs, c2);
  const c = document.createElement("canvas"); c.width = c.height = size; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(r.domElement, 0, 0, size, size);
  return c.toDataURL("image/png").split(",")[1];
}, size, zoom, tip);
const big = [2.15, [290, 415]], small = [1.6, [190, 310]];
for (const [name, size, [zoom, tip]] of [["192", 192, big], ["512", 512, big], ["round", 512, small], ["apple", 180, big]])
  await writeFile(join(root, "images", "app", `${name}.png`), Buffer.from(await draw(size, zoom, tip), "base64"));
await browser.close();
