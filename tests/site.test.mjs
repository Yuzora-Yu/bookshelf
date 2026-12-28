import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { isPublicBook } from "../scripts/activity.mjs";
import {
  loadBooks,
  loadArchivedBooks,
  normalizeBase,
  renderMarkdown,
} from "../scripts/content.mjs";
import {
  preferences,
  progress,
  progressKey,
  resumeUrl,
  searchable,
} from "../public/assets/storage.js";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
async function publicBooks() {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  return (await loadBooks(root)).filter((book) => isPublicBook(book, today));
}
test("the shelf and current catalog list every public book once, newest first", async () => {
  const books = await publicBooks();
  const expected = books.toSorted((a, b) => b.publishedAt.localeCompare(a.publishedAt)
    || (Number(b.number) || 0) - (Number(a.number) || 0) || a.id.localeCompare(b.id));
  const home = await fs.readFile(path.join(root, "dist/index.html"), "utf8");
  const cards = [...home.matchAll(/<article class="book-card" data-book="([^"]+)"/g)];
  assert.deepEqual(cards.map((match) => match[1]), expected.map((book) => book.id));
  const catalog = JSON.parse(await fs.readFile(path.join(root, "dist/assets/catalog.json"), "utf8"));
  const current = catalog.filter(({ id, href }) => href.endsWith(`/books/${id}/`));
  assert.deepEqual(current.map(({ id, edition }) => [id, edition]),
    expected.map(({ id, edition }) => [id, edition || ""]));
  assert.equal(catalog.length, books.length + (await loadArchivedBooks(root)).length);
});
test("portal navigation keeps the same category order on library, detail, reader and 404", async () => {
  const book = (await publicBooks())[0];
  const pages = ["index.html", "404.html", `books/${book.id}/index.html`,
    `books/${book.id}/read/${book.edition ? `${book.edition}/` : ""}01.html`];
  const expected = ["GAMES", "TOOLS", "BOOKS", "OTHERS", "ABOUT"];
  for (const file of pages) {
    const html = await fs.readFile(path.join(root, "dist", file), "utf8");
    const menus = [...html.matchAll(/<nav class="(?:portal-nav|book-site-nav)"[^>]*>([\s\S]*?)<\/nav>/g)];
    assert.equal(menus.length, 2, file);
    for (const [, menu] of menus) {
      const labels = [...menu.matchAll(/<a\b[^>]*>([^<]*)<\/a>/g)]
        .map(([, label]) => label).filter((label) => label !== "YU-ZORAトップ");
      assert.deepEqual(labels, expected, file);
      assert.match(menu, /href="https:\/\/yu-zora\.com\/others\/"/);
      assert.doesNotMatch(menu, /project_sixth|others\/review/);
    }
  }
});
test("the supplied trial notice appears in the home banner above the BOOKS title", async () => {
  const notice = "※AIに自分を驚かせる小説を書かせたかったのですが、まだまだ試作段階です。";
  const home = await fs.readFile(path.join(root, "dist/index.html"), "utf8");
  assert.ok(home.includes(`<strong>小説の本文はChatGPTが執筆しています。</strong><p>${notice}</p>`));
  assert.ok(home.indexOf('class="portal-header"') < home.indexOf('class="home-trial-notice"'));
  assert.ok(home.indexOf(notice) < home.indexOf('<h1 class="yu-section-title">BOOKS</h1>'));
  assert.ok(home.indexOf(notice) < home.indexOf('aria-label="BOOKS内のナビゲーション"'));
  assert.ok(home.indexOf(notice) < home.indexOf('id="featured-book"'));
  const book = (await publicBooks())[0];
  for (const file of ["404.html", `books/${book.id}/index.html`, `books/${book.id}/read/${book.edition ? book.edition + "/" : ""}01.html`]) {
    const html = await fs.readFile(path.join(root, "dist", file), "utf8");
    assert.ok(!html.includes(notice), file);
    if (file !== "404.html") assert.ok(html.includes('<p class="book-authorship">小説の本文はChatGPTが執筆しています。</p>'), file);
  }
});

test("all 30 original chapters and their manuscript are retained as an edition", async () => {
  const book = (await loadBooks(root, "content/editions")).find(
    (b) => b.id === "ame-wo-tojikomeru",
  );
  assert.equal(book.chapters.length, 30);
  assert.equal(book.charCount, 80684);
  assert.match(book.chapters[0].title, /箱の底/);
  assert.match(book.chapters[29].title, /返却口/);
  assert.equal(book.status, "completed");
});
test("the revised first novel has independent reading progress and correct diagram placement", async () => {
  const book = (await loadArchivedBooks(root)).find((b) => b.id === "ame-wo-tojikomeru" && b.edition === "revised-20260920-3");
  assert.equal(book.edition, "revised-20260920-3");
  assert.equal(book.chapters.length, 24);
  assert.match(book.chapters[0].title, /^第一章　返却済み/);
  assert.match(book.chapters.at(-1).body, /了$/);
  assert.equal(progressKey(book.id), `yuzora:bookshelf:progress:v1:${book.id}`);
  assert.notEqual(progressKey(book.id, book.edition), progressKey(book.id));
  const buildInfo = JSON.parse(await fs.readFile(path.join(root, "dist/build-info.json"), "utf8"));
  const catalog = JSON.parse(await fs.readFile(path.join(root, "dist/assets/catalog.json"), "utf8"));
  const versions = catalog.filter((b) => b.id === book.id);
  assert.equal(versions.length, 5);
  assert.equal(new Set(versions.map((b) => b.readBase)).size, 5);
  const saved = progress({ chapter: 20, anchor: "p004", updatedAt: 123 }, 30);
  const legacy = versions.find((b) => !b.edition);
  assert.equal(
    resumeUrl(legacy, saved),
    `${buildInfo.base}books/ame-wo-tojikomeru/read/20.html#p004`,
  );
  for (const [chapter, asset, anchor] of [["07", "campus-20260920.svg", "私も廊下までついていった"], ["06", "north-20260920.svg", "北町の戸は普通の鍵"]]) {
    const html = await fs.readFile(path.join(root, `dist/books/${book.id}/read/${book.edition}/${chapter}.html`), "utf8");
    assert.ok(html.indexOf(asset) > html.indexOf(anchor));
    assert.ok(html.indexOf(asset) < html.indexOf("</article>"));
    assert.match(html, /data-edition="revised-20260920-3"/);
  }
  const oldChapter = await fs.readFile(path.join(root, `dist/books/${book.id}/read/02.html`), "utf8");
  assert.match(oldChapter, /edition-chip archive">旧版/);
  assert.match(oldChapter, /data-edition=""/);
});
test("mount paths are explicit and cannot escape the site", () => {
  for (const base of ["/", "/bookshelf/", "/stories/books/"])
    assert.equal(normalizeBase(base), base);
  for (const invalid of [
    "//evil/",
    "/../",
    "bookshelf",
    "/bookshelf",
    "/<script>/",
  ])
    assert.throws(() => normalizeBase(invalid));
});
test("vol.002 tenth revision is complete and keeps every earlier edition separate", async () => {
  const book = (await loadBooks(root)).find((b) => b.id === "mukae-no-nai-asa");
  assert.equal(book.number, "002");
  assert.equal(book.status, "completed");
  assert.equal(book.edition, "revised-20260930-10");
  assert.equal(book.chapters.length, 28);
  assert.match(book.chapters[0].title, /^序章/);
  assert.match(book.chapters[1].title, /^第一章　屋根のない駅/);
  assert.match(book.chapters[2].title, /^第二章　名前を知っている/);
  assert.match(book.chapters[3].title, /^第三章　撮影室/);
  assert.match(book.chapters[14].title, /^第十四章　片方の補助輪/);
  assert.match(book.chapters[15].title, /^第十五章　店の中/);
  assert.match(book.chapters[22].title, /^第二十二章　返す日/);
  assert.match(book.chapters.at(-2).title, /^第二十六章　向かいの席/);
  assert.match(book.chapters.at(-1).title, /^終章/);
  assert.match(book.chapters.at(-1).body, /彼は自分の歩幅であとを追った。$/);
  const detail = await fs.readFile(path.join(root, "dist/books/mukae-no-nai-asa/index.html"), "utf8");
  assert.match(detail, /序章から読む/);
  assert.match(detail, /序章・本編26章・終章/);
  assert.match(detail, /第四改稿版/);
  assert.match(detail, /第五改稿版/);
  assert.match(detail, /第六改稿版/);
  assert.match(detail, /第七改稿版/);
  assert.match(detail, /第八改稿版/);
  assert.match(detail, /第九改稿版/);
  assert.match(detail, /最新版/);
  assert.match(detail, /第三改稿版/);
  assert.match(detail, /第二改稿版/);
  assert.match(detail, /第一改稿版/);
  assert.match(detail, /箱二つと、ミシン一台/);
  assert.doesNotMatch(detail, /characters-revised6-pencil\.png/);
  assert.doesNotMatch(detail, /characters-revised8-20260924\.png/);
  assert.equal(book.characters.length, 15);
  for (const { name, portrait } of book.characters) {
    assert.ok(portrait, name);
    assert.ok(detail.includes(`/assets/books/${book.id}/${portrait.file}" width="${portrait.width}" height="${portrait.height}"`), name);
    assert.ok(detail.includes(`aria-label="${name}の人物画を拡大`), name);
  }
  for (const chapter of book.chapters) {
    const number = String(chapter.number).padStart(2, "0");
    const html = await fs.readFile(path.join(root, `dist/books/mukae-no-nai-asa/read/${book.edition}/${number}.html`), "utf8");
    assert.doesNotMatch(html, /class="reader-figure/);
  }
  const opening = await fs.readFile(path.join(root, `dist/books/mukae-no-nai-asa/read/${book.edition}/01.html`), "utf8");
  assert.ok(!opening.includes("factory-pencil.png"));
  const factory = await fs.readFile(path.join(root, `dist/books/mukae-no-nai-asa/read/${book.edition}/08.html`), "utf8");
  assert.ok(!factory.includes("factory-pencil.png"));
});
test("vol.003 retains its complete sequence and introduces diagrams only with their prose", async () => {
  const books = await loadBooks(root);
  const book = (await loadArchivedBooks(root)).find((b) => b.id === "hako-no-soto-de-machiawase" && b.edition === "revised-20260920-3");
  const current = books.find((b) => b.id === book.id);
  const currentDetail = await fs.readFile(path.join(root, "dist/books", book.id, "index.html"), "utf8");
  assert.equal(current.characters.length, 9);
  assert.doesNotMatch(currentDetail, /characters-pencil-20260920-3\.png/);
  assert.match(currentDetail, /人物画は画像生成を使用しています。/);
  for (const { name, portrait } of current.characters) {
    assert.ok(portrait, name);
    const src = `/assets/books/${book.id}/${portrait.file}`;
    assert.ok(currentDetail.includes(`${src}" width="${portrait.width}" height="${portrait.height}"`), name);
    assert.ok(currentDetail.includes(`aria-label="${name}の人物画を拡大`), name);
  }
  const policy = JSON.parse(await fs.readFile(path.join(root, "worker/generated/edition-policy.json"), "utf8"));
  assert.ok(policy.protectedAssets.includes(`/assets/books/${book.id}/${book.portrait}`));
  assert.equal(book.number, "003");
  assert.equal(book.edition, "revised-20260920-3");
  assert.equal(book.characters.length, 9);
  assert.equal(book.status, "completed");
  assert.equal(book.chapters.length, 27);
  assert.ok(book.charCount > 20000);
  assert.match(book.chapters[0].title, /^序章/);
  assert.match(book.chapters.at(-1).title, /^終章/);
  assert.match(book.chapters.at(-1).body, /了$/);
  for (const quote of ["「僕が運びました」", "「東倉庫まで。頼まれたとおりに」", "「中は見た？」"])
    assert.ok(book.chapters[19].body.includes(quote));
  assert.equal(books.filter((b) => b.featured).length, 1);
  assert.ok(books.findIndex((b) => b.id === book.id) < books.findIndex((b) => b.number === "002"));
  const opening = await fs.readFile(path.join(root, `dist/books/${book.id}/read/${book.edition}/01.html`), "utf8");
  assert.ok(!opening.includes("cases.svg"));
  assert.ok(!opening.includes("folding-wall.svg"));
  for (const [key, file, anchor] of [["06", "cases.svg", "積込みに使うフォルダへ保存した"], ["07", "folding-wall.svg", "横幅が三分の一になった"]]) {
    const html = await fs.readFile(path.join(root, `dist/books/${book.id}/read/${book.edition}/${key}.html`), "utf8");
    assert.ok(html.indexOf(file) > html.indexOf(anchor));
    assert.ok(html.indexOf(file) < html.indexOf("</article>"));
    assert.match(html, /class="reader-figure inline-figure" open/);
  }
  const detail = await fs.readFile(path.join(root, `dist/books/${book.id}/editions/${book.edition}/index.html`), "utf8");
  assert.match(detail, /小劇場に集う九人の鉛筆画/);
});
test("vol.004 keeps all thirty chapters and introduces its inn before using its layout", async () => {
  const books = await loadBooks(root);
  const book = (await loadArchivedBooks(root)).find((b) => b.number === "004" && b.edition === "revised-20260921");
  assert.equal(book.id, "yama-wo-oriru-niwa-mada-hayai");
  assert.equal(book.status, "completed");
  assert.equal(book.chapters.length, 30);
  assert.ok(book.charCount > 20000);
  // Later volumes may precede vol.004, but the original volumes must retain their order.
  const originalIds = new Set((await loadBooks(root, "content/editions")).map((b) => b.id));
  assert.equal(books.find((b) => originalIds.has(b.id))?.id, book.id);
  assert.equal(books.filter((b) => b.featured).length, 1);
  assert.ok(book.featured);
  assert.match(book.chapters[0].title, /^序章/);
  assert.match(book.chapters.at(-1).title, /^終章/);
  assert.equal(book.edition, "revised-20260921");
  const diagram = await fs.readFile(path.join(root, `dist/books/${book.id}/read/${book.edition}/05.html`), "utf8");
  assert.ok(diagram.indexOf("inn.svg") > diagram.indexOf("庭から右へ、玄関へ上がる坂が延びていた。"));
  assert.ok(diagram.indexOf("inn.svg") < diagram.indexOf("</article>"));
  const opening = await fs.readFile(path.join(root, `dist/books/${book.id}/read/${book.edition}/01.html`), "utf8");
  assert.ok(!opening.includes("inn.svg"));
  assert.ok(!opening.includes("guests-pencil.png"));
});
test("prose preserves paragraphs and quotes without allowing HTML injection", () => {
  const html = renderMarkdown(
    "一段目。\n続き。\n\n> **記録**\n\n<script>alert(1)</script>\n\n＊",
  );
  assert.match(html, /<p>一段目。<br>続き。<\/p>/);
  assert.match(html, /<blockquote><p><strong>記録<\/strong>/);
  assert.ok(!html.includes("<script>"));
  assert.match(html, /role="separator"/);
});
test("bad or obsolete bookmarks cannot create unsafe links", () => {
  assert.equal(progress(null, 30), null);
  assert.equal(progress({ chapter: 31, updatedAt: 1 }, 30), null);
  assert.equal(progress({ chapter: 1, updatedAt: "bad" }, 30), null);
  const p = progress(
    { chapter: 2, anchor: "javascript:bad", updatedAt: 1, finished: true },
    30,
  );
  assert.equal(p.anchor, "p000");
  assert.equal(p.finished, false);
  assert.equal(
    resumeUrl({ readBase: "/books/x/read/" }, p),
    "/books/x/read/02.html#p000",
  );
  assert.equal(
    progress({ chapter: 30, updatedAt: 1, finished: true }, 30).finished,
    true,
  );
});
test("preferences recover from malformed stored data; search supports kana variants", () => {
  assert.deepEqual(preferences(null), { font: 20, theme: "paper" });
  assert.deepEqual(preferences({ font: 999, theme: "url(bad)" }), {
    font: 20,
    theme: "paper",
  });
  assert.deepEqual(preferences({ font: 26, theme: "night" }), {
    font: 26,
    theme: "night",
  });
  assert.equal(searchable("ミステリー Ａ"), searchable("みすてりー a"));
});
async function files(directory) {
  const result = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const name = path.join(directory, entry.name);
    result.push(...(entry.isDirectory() ? await files(name) : [name]));
  }
  return result;
}
test("every generated internal page, asset and fragment resolves", async () => {
  const dist = path.join(root, "dist");
  const info = JSON.parse(
    await fs.readFile(path.join(dist, "build-info.json"), "utf8"),
  );
  const all = await files(dist);
  const htmlFiles = all.filter((f) => f.endsWith(".html"));
  assert.equal(
    htmlFiles.length,
    2 + [...info.books, ...(info.archives || [])].reduce((n, b) => n + 1 + b.chapters, 0),
  );
  for (const file of htmlFiles) {
    const html = await fs.readFile(file, "utf8");
    for (const match of html.matchAll(/(?:href|src)="([^"<>]+)"/g)) {
      const ref = match[1];
      if (/^(https?:|mailto:)/.test(ref)) continue;
      let [local, fragment] = ref.split("#");
      let target = file;
      if (local) {
        assert.ok(local.startsWith(info.base), `${file}: wrong mount ${ref}`);
        target = path.join(dist, local.slice(info.base.length));
        if (local.endsWith("/")) target = path.join(target, "index.html");
      }
      await fs.access(target);
      if (fragment && target.endsWith(".html")) {
        const destination = await fs.readFile(target, "utf8");
        assert.ok(
          destination.includes(`id="${fragment}"`),
          `${file}: missing fragment ${ref}`,
        );
      }
    }
  }
  assert.ok(!all.some((f) => /制作資料|検証|プロット/.test(f)));
  const chapter2 = await fs.readFile(
    path.join(dist, "books/ame-wo-tojikomeru/read/02.html"),
    "utf8",
  );
  assert.match(chapter2, /campus\.svg/);
  assert.ok(!chapter2.includes("north.svg"));
  assert.match(chapter2, /class="reader-figure inline-figure" open/);
  assert.ok(chapter2.indexOf('campus.svg') > chapter2.indexOf('保管室は廊下より一段高く'));
  assert.ok(chapter2.indexOf('campus.svg') < chapter2.indexOf('航がよく座るのは'));
  const chapter20 = await fs.readFile(path.join(dist, 'books/ame-wo-tojikomeru/read/20.html'), 'utf8');
  assert.match(chapter20, /class="reader-figure inline-figure" open/);
  assert.ok(chapter20.indexOf('north.svg') > chapter20.indexOf('瀬川は北町の資料室の見取り図を見せた'));
});

// Hashes normalize line endings only; editing any archived prose must fail.
test("all four originals remain intact and each edition has independent URLs and progress", async () => {
  const originals = await loadBooks(root, "content/editions");
  const current = await publicBooks();
  const expected = JSON.parse(await fs.readFile(path.join(root, "docs/archived-manuscripts.json"), "utf8"));
  assert.equal(originals.length, 4);
  for (const original of originals)
    assert.ok(current.some((book) => book.id === original.id), original.id);
  const catalog = JSON.parse(await fs.readFile(path.join(root, "dist/assets/catalog.json"), "utf8"));
  const counts = { "001": [30, 80684], "002": [25, 47840], "003": [22, 31491], "004": [23, 35910] };
  for (const book of originals) {
    assert.deepEqual([book.chapters.length, book.charCount], counts[book.number.padStart(3, "0")]);
    const dir = path.join(root, "content/editions", book.id, "chapters");
    assert.deepEqual((await fs.readdir(dir)).sort(), Object.keys(expected[book.id]).sort());
    for (const [file, hash] of Object.entries(expected[book.id])) {
      const prose = (await fs.readFile(path.join(dir, file), "utf8")).replaceAll("\r\n", "\n");
      assert.equal(crypto.createHash("sha256").update(prose).digest("hex"), hash, book.id + "/" + file);
    }
    const editions = catalog.filter(b => b.id === book.id);
    assert.equal(new Set(editions.map(b => b.readBase)).size, book.id === "mukae-no-nai-asa" ? 11 : book.id === "hako-no-soto-de-machiawase" ? 9 : book.id === "ame-wo-tojikomeru" ? 5 : 6);
    const revised = current.find(b => b.id === book.id);
    assert.equal(revised.edition, book.id === "mukae-no-nai-asa" ? "revised-20260930-10" : book.id === "ame-wo-tojikomeru" ? "revised-20261005-5" : book.id === "hako-no-soto-de-machiawase" ? "revised-20261005-9" : "revised-20261005-11");
    assert.notEqual(progressKey(book.id), progressKey(book.id, revised.edition));
    const oldHtml = await fs.readFile(path.join(root, "dist/books", book.id, "read/01.html"), "utf8");
    assert.match(oldHtml, /edition-chip archive">旧版/);
    const newHtml = await fs.readFile(path.join(root, "dist/books", book.id, "read", revised.edition, "01.html"), "utf8");
    assert.ok(newHtml.includes(`data-edition="${revised.edition}"`));
  }
});


test("archived revisions preserve prose, metadata and saved reading locations", async () => {
  const hashes = JSON.parse(await fs.readFile(path.join(root, "docs/archived-revised-manuscripts.json"), "utf8"));
  for (const [edition, files] of Object.entries(hashes)) {
    for (const [name, hash] of Object.entries(files)) {
      const text = (await fs.readFile(path.join(root, "content/revisions", edition, name), "utf8")).replaceAll("\r\n", "\n");
      assert.equal(crypto.createHash("sha256").update(text).digest("hex"), hash, edition + "/" + name);
    }
  }
  const id = "mukae-no-nai-asa";
  const archives = await loadArchivedBooks(root);
  const firstRevision = archives.find(b => b.id === id && b.edition === "revised-20260918");
  const secondRevision = archives.find(b => b.id === id && b.edition === "revised-20260918-2");
  const thirdRevision = archives.find(b => b.id === id && b.edition === "revised-20260919-3");
  const fourthRevision = archives.find(b => b.id === id && b.edition === "revised-20260919-4");
  const fifthRevision = archives.find(b => b.id === id && b.edition === "revised-20260920-5");
  const sixthRevision = archives.find(b => b.id === id && b.edition === "revised-20260920-6");
  const eighthRevision = archives.find(b => b.id === id && b.edition === "revised-20260923-8");
  assert.equal(firstRevision.chapters.length, 25);
  assert.equal(secondRevision.chapters.length, 21);
  assert.equal(thirdRevision.chapters.length, 22);
  assert.equal(fourthRevision.chapters.length, 24);
  assert.equal(fifthRevision.chapters.length, 24);
  assert.equal(sixthRevision.chapters.length, 25);
  assert.equal(eighthRevision.chapters.length, 27);
  assert.match(eighthRevision.chapters[2].title, /^第二章　四分/);
  const buildInfo = JSON.parse(await fs.readFile(path.join(root, "dist/build-info.json"), "utf8"));
  const catalog = JSON.parse(await fs.readFile(path.join(root, "dist/assets/catalog.json"), "utf8"));
  const versions = catalog.filter(b => b.id === id);
  assert.equal(versions.length, 11);
  assert.equal(new Set(versions.map(b => progressKey(id, b.edition))).size, 11);
  const old = versions.find(b => b.edition === firstRevision.edition);
  assert.equal(
    resumeUrl(old, progress({ chapter: 25, anchor: "p004", updatedAt: 1 }, 25)),
    `${buildInfo.base}books/${id}/read/revised-20260918/25.html#p004`,
  );
  const detailPath = old.href.startsWith(buildInfo.base)
    ? old.href.slice(buildInfo.base.length)
    : old.href.replace(/^\/+/, "");
  const detail = await fs.readFile(path.join(root, "dist", detailPath, "index.html"), "utf8");
  assert.ok(detail.includes("最新版へ戻る"));
  assert.ok(detail.includes("第十改稿版（最新版）"));
  const firstChapter = await fs.readFile(path.join(root, "dist/books", id, "read/revised-20260918/02.html"), "utf8");
  assert.ok(firstChapter.includes("studio-pencil.png"));
  assert.ok(!firstChapter.includes("studio-interior-revised2-pencil.png"));
  const secondChapter = await fs.readFile(path.join(root, "dist/books", id, "read/revised-20260918-2/02.html"), "utf8");
  assert.ok(secondChapter.includes("studio-interior-revised2-pencil.png"));
  const thirdOpening = await fs.readFile(path.join(root, "dist/books", id, "read/revised-20260919-3/01.html"), "utf8");
  assert.ok(thirdOpening.includes('data-edition="revised-20260919-3"'));
  assert.ok(thirdOpening.includes("宮下が最初にしたのは、通報ではなかった"));
  const fourth = versions.find(b => b.edition === fourthRevision.edition);
  assert.equal(resumeUrl(fourth, progress({ chapter: 20, anchor: "p004", updatedAt: 1 }, 24)), `${buildInfo.base}books/${id}/read/revised-20260919-4/20.html#p004`);
  const fourthFactory = await fs.readFile(path.join(root, "dist/books", id, "read/revised-20260919-4/08.html"), "utf8");
  assert.ok(fourthFactory.includes("factory-pencil.png"));
  const fifth = versions.find(b => b.edition === fifthRevision.edition);
  assert.equal(resumeUrl(fifth, progress({ chapter: 15, anchor: "p004", updatedAt: 1 }, 24)), `${buildInfo.base}books/${id}/read/revised-20260920-5/15.html#p004`);
  const fifthChapter = await fs.readFile(path.join(root, "dist/books", id, "read/revised-20260920-5/15.html"), "utf8");
  assert.match(fifthChapter, /第十四章　金曜十時/);
  const sixth = versions.find(b => b.edition === sixthRevision.edition);
  assert.equal(resumeUrl(sixth, progress({ chapter: 15, anchor: "p004", updatedAt: 1 }, 25)), `${buildInfo.base}books/${id}/read/revised-20260920-6/15.html#p004`);
  const sixthChapter = await fs.readFile(path.join(root, "dist/books", id, "read/revised-20260920-6/15.html"), "utf8");
  assert.match(sixthChapter, /第十四章　片方の補助輪/);
  const newChapter = await fs.readFile(path.join(root, "dist/books", id, "read/revised-20260921-7/16.html"), "utf8");
  assert.match(newChapter, /第十五章　空の椅子/);
  const currentOpening = await fs.readFile(path.join(root, "dist/books", id, "read/revised-20260921-7/01.html"), "utf8");
  assert.ok(currentOpening.includes('data-edition="revised-20260921-7"'));
});

test("2026-10-05 editions keep complete reading sequences and separate every saved position", async () => {
 const books = await loadBooks(root);
 const catalog = JSON.parse(await fs.readFile(path.join(root, "dist/assets/catalog.json"), "utf8"));
 for (const [id, edition, count, lastTitle, previous] of [
  ["ame-wo-tojikomeru", "revised-20261005-5", 24, /^第二十四章/, "revised-20260920-3"],
  ["hako-no-soto-de-machiawase", "revised-20261005-9", 19, /^終章/, "revised-20260920-3"],
  ["yama-wo-oriru-niwa-mada-hayai", "revised-20261005-11", 21, /^終章/, "revised-20260921"],
 ]) {
  const book = books.find(b => b.id === id);
  assert.equal(book.edition, edition);
  assert.equal(book.chapters.length, count);
  assert.match(book.chapters[0].title, /^第一章/);
  assert.match(book.chapters.at(-1).title, lastTitle);
  assert.notEqual(progressKey(id, edition), progressKey(id, previous));
  const prior = catalog.find(b => b.id === id && b.edition === previous);
  assert.ok(prior);
  const detail = await fs.readFile(path.join(root, "dist/books", id, "index.html"), "utf8");
  assert.match(detail, /本文はChatGPTが執筆した試作です。公開後も添削・改稿を続けています。/);
  assert.match(detail, /<select/);
  for (const chapter of book.chapters) {
   const html = await fs.readFile(path.join(root, "dist/books", id, "read", edition, chapter.key + ".html"), "utf8");
   assert.ok(html.includes('data-edition="' + edition + '"'));
   assert.ok(html.replace(/<p id="p\d+">/g, "<p>").includes(renderMarkdown(chapter.body)));
   assert.doesNotMatch(html, /class="reader-figure/);
  }
 }
});

test("vol.003 ninth revision retains its eighth revision and every chapter", async () => {
 const current = (await loadBooks(root)).find(b => b.number === "003");
 const previous = (await loadArchivedBooks(root)).find(b => b.id === current.id && b.edition === "revised-20261005-8");
 assert.equal(current.edition, "revised-20261005-9");
 assert.equal(current.chapters.length, 19);
 assert.equal(previous.chapters.length, 19);
 const detail = await fs.readFile(path.join(root, "dist/books", current.id, "index.html"), "utf8");
 assert.match(detail, /<strong>第九改稿版<\/strong>/);
 assert.match(detail, /第八改稿版 · 2026\.10\.05/);
 assert.notEqual(progressKey(current.id, current.edition), progressKey(previous.id, previous.edition));
 assert.match(current.chapters[15].body, /救急/);
 for (const book of [current, previous]) {
  for (const chapter of book.chapters) {
   const html = await fs.readFile(path.join(root, "dist/books", book.id, "read", book.edition, chapter.key + ".html"), "utf8");
   assert.ok(html.replace(/<p id="p\d+">/g, "<p>").includes(renderMarkdown(chapter.body)), book.edition + "/" + chapter.key);
  }
 }
});

test("vol.004 tenth revision preserves thirty old chapters and publishes twenty-one chapters", async () => {
 const current=(await loadArchivedBooks(root)).find(b=>b.number==="004"&&b.edition==="revised-20261005-10");
 const prior=(await loadArchivedBooks(root)).find(b=>b.id===current.id&&b.edition==="revised-20261005-9");
 assert.equal(current.edition,"revised-20261005-10");assert.equal(current.chapters.length,21);assert.equal(prior.chapters.length,30);
 const detail=await fs.readFile(path.join(root,"dist/books",current.id,"index.html"),"utf8");
 assert.ok(detail.includes('第十改稿版 · 2026.10.05'));assert.ok(detail.includes('第九改稿版 · 2026.10.05'));
 assert.notEqual(progressKey(current.id,current.edition),progressKey(prior.id,prior.edition));
 for(const book of [current,prior])for(const chapter of book.chapters){const html=await fs.readFile(path.join(root,"dist/books",book.id,"read",book.edition,chapter.key+".html"),"utf8");assert.ok(html.replace(/<p id="p\d+">/g,"<p>").includes(renderMarkdown(chapter.body)));}
});

test("vol.004 eleventh revision preserves the tenth edition and its reading locations", async () => {
 const current=(await loadBooks(root)).find(b=>b.number==="004");
 const prior=(await loadArchivedBooks(root)).find(b=>b.id===current.id&&b.edition==="revised-20261005-10");
 assert.equal(current.edition,"revised-20261005-11");assert.equal(current.chapters.length,21);assert.equal(prior.chapters.length,21);
 assert.notEqual(progressKey(current.id,current.edition),progressKey(prior.id,prior.edition));
 const catalog=JSON.parse(await fs.readFile(path.join(root,"dist/assets/catalog.json"),"utf8"));
 const old=catalog.find(b=>b.id===current.id&&b.edition===prior.edition);
 assert.ok(resumeUrl(old,progress({chapter:20,anchor:"p004",updatedAt:1},21)).endsWith("/read/revised-20261005-10/20.html#p004"));
 const detail=await fs.readFile(path.join(root,"dist/books",current.id,"index.html"),"utf8");
 assert.ok(detail.includes('<strong>第十一改稿版</strong>'));assert.ok(detail.includes('第十改稿版 · 2026.10.05'));
 for(const book of [current,prior])for(const chapter of book.chapters){const html=await fs.readFile(path.join(root,"dist/books",book.id,"read",book.edition,chapter.key+".html"),"utf8");assert.ok(html.replace(/<p id="p\d+">/g,"<p>").includes(renderMarkdown(chapter.body)));}
});
