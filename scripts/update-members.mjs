// ハロー！プロジェクト公式サイトからメンバー情報を取得して、ゲームのデータを更新するスクリプト。
//   data/members.js        グループ・メンバー(公式サイトのプロフィール順)・メンバーカラー
//   data/photos/<id>.js    そのグループのアー写(index.html を直接開いても3Dに貼れるように、画像を文字にして埋めこむ)
//   images/groups/         タイトル画面のグループ写真
//
// 使い方: node scripts/update-members.mjs
// GitHub Actions (.github/workflows/update-members.yml) から毎日実行される。
// 加入・卒業・改名・カラー変更・アー写の更新・新グループは、すべて自動で反映される。

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = "https://helloproject.com";
const DATA_FILE = join(ROOT, "data", "members.js");
const PHOTO_DIR = join(ROOT, "data", "photos");
const IMAGE_DIR = join(ROOT, "images", "groups");
const USER_AGENT = "Mozilla/5.0 (compatible; member-data-updater/1.0)";
const REQUEST_INTERVAL_MS = 500;

// グループは公式サイトのナビゲーション (Artist) から自動で検出する。
// 新グループが追加されれば自動でゲームに加わり、解散すれば消える。

// ゲームの対象外にするグループ (公式サイトの URL の slug で判定)。
// 研修生 (helloprokenshusei, helloprokenshuseihokkaido など) と OG (卒業メンバー) を除外。
const EXCLUDE = [/kenshusei/, /^og$/];
const isExcluded = (slug) => EXCLUDE.some((re) => re.test(slug));

// 既存グループのサイト内キー (画像ファイル名などに使う)。ここにない新グループは slug がそのままキーになる。
const KNOWN_IDS = {
    morningmusume: "morning",
    angerme: "ange",
    juicejuice: "juice",
    tsubakifactory: "tsubaki",
    beyooooonds: "beyo",
    ochanorma: "ocha",
    rosychronicle: "rosy",
};

// トップページから、グループ一覧・グループ写真・グループカラーを取得する
async function discoverGroups() {
    const html = await fetchWithRetry(`${BASE}/`);
    const slugs = [];
    for (const m of html.matchAll(/<a href="\/([a-z0-9_-]+)\/"[^>]*class="[^"]*NavigationLink--group[^"]*"/g)) {
        if (!slugs.includes(m[1])) slugs.push(m[1]);
    }
    if (slugs.length === 0) {
        throw new Error("トップページからグループ一覧を取得できませんでした (サイトの構造が変わった可能性)");
    }
    const excluded = slugs.filter(isExcluded);
    if (excluded.length) console.log(`対象外: ${excluded.join(", ")}`);

    // トップページの「Artist」欄のグループ写真 (1500x1000)。なければグループページの og:image を使う
    const images = {};
    const artists = html.slice(html.indexOf("commonGrid--artists"));
    for (const m of artists.matchAll(/<a [^>]*href="\/([a-z0-9_-]+)\/"[^>]*>\s*<div class="Thumbnail[^"]*"><img src="([^"]+)"/g)) {
        images[m[1]] ??= m[2];
    }

    // サイトの CSS に定義されているグループカラー (--color-<slug>-primary / -secondary)
    let css = "";
    for (const m of html.matchAll(/<link rel="stylesheet" href="(\/[^"]+\.css)"/g)) {
        css += await fetchWithRetry(new URL(m[1], BASE).href);
    }
    const cssColor = (slug, kind) =>
        css.match(new RegExp(`--color-${slug}-${kind}:\\s*(#[0-9a-fA-F]{3,6})`))?.[1].toLowerCase() ?? null;

    const groups = slugs.filter((s) => !isExcluded(s)).map((slug) => ({
        id: KNOWN_IDS[slug] ?? slug,
        slug,
        image: images[slug] ?? null,
        colors: { primary: cssColor(slug, "primary"), secondary: cssColor(slug, "secondary") },
    }));
    // ハロー！プロジェクト全体の色 (タイトル画面に使う)
    const helloColor = { primary: cssColor("hello", "primary"), secondary: cssColor("hello", "secondary") };
    return { groups, helloColor };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWithRetry(url, asBuffer = false) {
    for (let attempt = 1; ; attempt++) {
        try {
            await sleep(REQUEST_INTERVAL_MS);
            const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return asBuffer ? Buffer.from(await res.arrayBuffer()) : await res.text();
        } catch (e) {
            if (attempt >= 3) throw new Error(`${url}: ${e.message}`);
            await sleep(2000 * attempt);
        }
    }
}

function decodeEntities(s) {
    return s
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
}

// #abc → #aabbcc (ゲーム側は6けたで計算する)
const longHex = (h) => (h.length === 4 ? "#" + [...h.slice(1)].map((c) => c + c).join("") : h);
const clean = (s) => decodeEntities(s.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

// グループページ: グループ名・グループ写真(予備)・メンバー一覧(順番・正方形アー写)
function parseGroupPage(html, slug) {
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
    const name = title ? decodeEntities(title).split(" - ")[0].trim() : null;
    const groupImage = html.match(/property="og:image"\s+content="([^"]+)"/)?.[1]
        ?? html.match(/og:image"\s+content="([^"]+)"/)?.[1];

    const members = [];
    const re = new RegExp(
        `<div class="MemberPanel"><a href="/${slug}/([a-z0-9_-]+)/"[\\s\\S]*?<img src="([^"]+)"`,
        "g",
    );
    for (const m of html.matchAll(re)) {
        if (!members.some((x) => x.id === m[1])) {
            members.push({ id: m[1], thumb: m[2] });
        }
    }
    return { name, groupImage, members };
}

// メンバーページ: 名前・メンバーカラー名・カラーコード
function parseMemberPage(html) {
    const name = html.match(/<h1 class="postTitle[^"]*"[^>]*>([\s\S]*?)<\/h1>/)?.[1];
    const colorTag = html.match(
        /<dd class="MemberHeader__color[^"]*"[^>]*style="background-color:\s*(#[0-9a-fA-F]{3,6})"[^>]*>([\s\S]*?)<\/dd>/,
    );
    return {
        name: name ? clean(name) : null,
        color: colorTag ? clean(colorTag[2]) : null,
        code: colorTag ? colorTag[1].toLowerCase() : null,
    };
}

// 公式サイトの画像 URL はファイル名がハッシュなので、変わったときだけ再ダウンロードする
function imageVersion(url) {
    return url.match(/([0-9a-f]{8})[0-9a-f]*\.\w+$/)?.[1] ?? "0";
}

async function saveImage(url, fileName, previousVersion, used) {
    const version = imageVersion(url);
    used.add(fileName);
    const path = join(IMAGE_DIR, fileName);
    let exists = true;
    try { await readFile(path); } catch { exists = false; }
    if (!exists || previousVersion !== version) {
        const buf = await fetchWithRetry(new URL(url, BASE).href, true);
        await writeFile(path, buf);
        console.log(`  画像を保存: ${fileName}`);
    }
    return `images/groups/${fileName}?v=${version}`;
}

// data/*.js は「代入文 + JSON」の形。JSON の部分だけを読み書きする
async function readData(path, fallback) {
    try {
        const s = await readFile(path, "utf8");
        return JSON.parse(s.slice(s.lastIndexOf("= {") + 2, s.lastIndexOf(";")));
    } catch { return fallback; }
}
const photoFile = (id) => join(PHOTO_DIR, `${id}.js`);

async function photoData(url) {
    const buf = await fetchWithRetry(new URL(url, BASE).href, true);
    const ext = url.match(/\.(\w+)(?:\?|$)/)?.[1].toLowerCase();
    const type = { jpg: "jpeg", jpeg: "jpeg", png: "png", webp: "webp", avif: "avif" }[ext];
    if (!type) throw new Error(`${url}: 画像の種類がわかりません`);
    return `data:image/${type};base64,${buf.toString("base64")}`;
}

async function main() {
    const previous = await readData(DATA_FILE, { groups: [] });
    const prevVersion = (path) => path?.match(/\?v=(\w+)/)?.[1];
    const prevGroups = Object.fromEntries(previous.groups.map((g) => [g.id, g]));

    await mkdir(IMAGE_DIR, { recursive: true });
    await mkdir(PHOTO_DIR, { recursive: true });
    const photoWrites = []; // 安全装置を通ってから書きこむ
    const used = new Set();
    const groups = [];

    const site = await discoverGroups();
    for (const g of site.groups) {
        console.log(`[${g.slug}]`);
        const html = await fetchWithRetry(`${BASE}/${g.slug}/`);
        const page = parseGroupPage(html, g.slug);
        if (!page.name || page.members.length === 0) {
            throw new Error(`${g.slug}: グループページを解析できませんでした (サイトの構造が変わった可能性)`);
        }

        const details = [];
        for (const m of page.members) {
            const detail = parseMemberPage(await fetchWithRetry(`${BASE}/${g.slug}/${m.id}/`));
            if (!detail.name) throw new Error(`${g.slug}/${m.id}: 名前を取得できませんでした`);
            details.push({ ...m, ...detail });
            console.log(`  ${detail.name} ${detail.color ?? "(カラー未発表)"} ${detail.code ?? ""}`);
        }

        // 結成直後などでメンバーカラーが1人も発表されていないグループは、発表されるまで出さない
        if (!details.some((d) => d.color)) {
            console.log(`  → メンバーカラー未発表のため ${page.name} はまだゲームに出しません`);
            continue;
        }

        const prev = prevGroups[g.id];
        const prevMembers = Object.fromEntries((prev?.members ?? []).map((m) => [m.id, m]));

        const groupImage = g.image ?? page.groupImage;
        const image = groupImage
            ? await saveImage(groupImage, `${g.id}.webp`, prevVersion(prev?.image), used)
            : prev?.image ?? null;

        const oldPhotos = await readData(photoFile(g.id), {}), photos = {}, members = [];
        for (const d of details) {
            const photo = imageVersion(d.thumb);
            const same = prevMembers[d.id]?.photo === photo && oldPhotos[d.id];
            if (!same) console.log(`  アー写を取得: ${d.name}`);
            photos[d.id] = same || await photoData(d.thumb);
            // カラー未発表のメンバーは color / code が null。発表されるまでゲームには登場しない
            members.push({ id: d.id, name: d.name, color: d.color, code: d.code && longHex(d.code), photo });
        }
        if (JSON.stringify(photos) !== JSON.stringify(oldPhotos)) {
            photoWrites.push([photoFile(g.id), `(window.HELLO_PHOTOS ||= {})[${JSON.stringify(g.id)}] = ${JSON.stringify(photos, null, 1)};\n`]);
        }
        // グループカラーが取れなかった場合は前回の値を使う
        const colors = g.colors.primary ? g.colors : prev?.colors ?? g.colors;
        groups.push({ id: g.id, slug: g.slug, name: page.name, image, colors, members });
    }

    // 安全装置: 前回から極端にメンバーが減っていたら、サイト側の不具合とみなして更新しない
    const total = (gs) => gs.reduce((n, g) => n + g.members.length, 0);
    if (total(previous.groups) > 0 && total(groups) < total(previous.groups) * 0.6) {
        throw new Error(`メンバー数が ${total(previous.groups)} → ${total(groups)} に急減したため更新を中止しました`);
    }

    const colored = (gs) => gs.reduce((n, g) => n + g.members.filter((m) => m.code).length, 0);
    if (colored(groups) < colored(previous.groups) * 0.6) {
        throw new Error(`カラーのわかるメンバーが ${colored(previous.groups)} → ${colored(groups)} に急減したため更新を中止しました`);
    }

    for (const [file, text] of photoWrites) await writeFile(file, text);

    // 解散などで使われなくなったファイルを削除
    for (const file of await readdir(PHOTO_DIR)) {
        if (!groups.some((g) => `${g.id}.js` === file)) await rm(join(PHOTO_DIR, file));
    }
    for (const file of await readdir(IMAGE_DIR)) {
        if (!used.has(file)) {
            await rm(join(IMAGE_DIR, file));
            console.log(`画像を削除: ${file}`);
        }
    }

    const theme = site.helloColor.primary ? site.helloColor : previous.theme ?? { primary: "#0080cb", secondary: null };
    const content = { theme, groups };
    const prevContent = JSON.stringify({ theme: previous.theme, groups: previous.groups });
    if (JSON.stringify(content) === prevContent) {
        console.log("変更なし");
        return;
    }
    const out = { updatedAt: new Date().toISOString(), ...content };
    await mkdir(dirname(DATA_FILE), { recursive: true });
    await writeFile(DATA_FILE, `// scripts/update-members.mjs が自動で作るファイル。手で直しても次の更新で上書きされる\nwindow.HELLO = ${JSON.stringify(out, null, 2)};\n`);
    console.log(`data/members.js を更新しました (${total(groups)}人)`);
}

main().catch((e) => {
    console.error(e.message);
    process.exit(1);
});
