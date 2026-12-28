import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildActivity, isPublicBook } from "./activity.mjs";
import { featuredOpening } from "./featured-opening.mjs";
import {
  bookArtwork,
  escape as e,
  loadBooks,
  loadArchivedBooks,
  normalizeBase,
  renderMarkdown,
} from "./content.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(
  await fs.readFile(path.join(root, "site.config.json"), "utf8"),
);
const authorshipNotice = "小説の本文はChatGPTが執筆しています。";
const projectNotice = "本文はChatGPTが執筆した試作です。公開後も添削・改稿を続けています。";
const base = normalizeBase(process.env.BASE_PATH || config.basePath);
const siteUrl = process.env.SITE_URL || config.siteUrl;
const origin = siteUrl ? new URL(siteUrl).origin : "";
const dist = path.join(root, "dist");
// Only the generated, fixed-name output folder is replaced.
if (path.dirname(dist) !== root || path.basename(dist) !== "dist")
  throw new Error("Unsafe output directory");
await fs.rm(dist, { recursive: true, force: true });
await fs.mkdir(dist, { recursive: true });
await fs.cp(path.join(root, "public"), dist, { recursive: true });
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const books = (await loadBooks(root)).filter((book) => isPublicBook(book, today));
const archivedBooks = await loadArchivedBooks(root);
const allEditions = [...books, ...archivedBooks];
const imagePaths = (book) => bookArtwork(book).map((name) => `/assets/books/${book.id}/${name}`);
const currentImages = new Set(books.flatMap(imagePaths));
const archiveImages = [...new Set(archivedBooks.flatMap(imagePaths))];
await fs.mkdir(path.join(root, "worker/generated"), { recursive: true });
await fs.writeFile(path.join(root, "worker/generated/edition-policy.json"), JSON.stringify({
  latestReadPrefixes: books.map((b) => `/books/${b.id}/read/${b.edition ? b.edition + "/" : ""}`),
  protectedAssets: archiveImages.filter((name) => !currentImages.has(name)),
}, null, 2) + "\n");
const editionKeys = allEditions.map((b) => `${b.id}:${b.edition || ""}`);
if (new Set(editionKeys).size !== editionKeys.length) throw new Error("Duplicate book edition");
const url = (s) => base + s;
const bookPath = (b) => `books/${b.id}/${b.archived ? `editions/${b.edition || "original"}/` : ""}`;
const bookUrl = (b) => url(bookPath(b));
const readPath = (b) => `books/${b.id}/read/${b.edition ? b.edition + "/" : ""}`;
const readUrl = (b, n = 1) =>
  url(`${readPath(b)}${String(n).padStart(2, "0")}.html`);
const asset = (b, name) => url(`assets/books/${b.id}/${name}`);
function renderCast(book) {
  const groupPortrait = book.portrait
    ? `<figure><img src="${e(asset(book, book.portrait))}" width="${e(book.portraitWidth || 1536)}" height="${e(book.portraitHeight || 1024)}" alt="${e(book.portraitAlt || "登場人物のモノクロ線画")}" loading="lazy"><figcaption>${e(book.portraitCaption)} <a href="${e(asset(book, book.portrait))}" target="_blank" rel="noopener">大きな画像を開く ↗</a></figcaption></figure>`
    : "";
  const cast = book.characters.map(({ name, reading, description, portrait }) => {
    const portraitUrl = portrait ? e(asset(book, portrait.file)) : "";
    const image = portrait
      ? `<dd class="cast-portrait"><a href="${portraitUrl}" target="_blank" rel="noopener" aria-label="${e(name)}の人物画を拡大（新しいタブ）"><img src="${portraitUrl}" width="${portrait.width}" height="${portrait.height}" alt="" loading="lazy"></a></dd>`
      : "";
    return `<div${portrait ? ' class="cast-entry--illustrated"' : ""}><dt>${e(name)}<small>${e(reading)}</small></dt><dd class="cast-description">${e(description)}</dd>${image}</div>`;
  }).join("");
  return `<section class="cast-section"><details><summary>登場人物を見る<span>ネタバレなし ＋</span></summary>${groupPortrait}<dl class="cast-list">${cast}</dl></details></section>`;
}
const socialImagePath = (book) => `assets/social/${book?.socialImage || (book ? `${book.id}.png` : config.socialImage || "bookshelf.png")}`;
const status = (b) => (b.status === "completed" ? "完結" : "連載中");
const contentsLabel = (b) => e(b.contentsLabel || `全${b.chapters.length}章`);
const icon =
  '<svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M4 6q6-2 12 2 6-4 12-2v20q-6-2-12 2-6-4-12-2zM16 8v20" stroke="currentColor" stroke-width="1.5"/></svg>';
const tags = (b) =>
  `<span class="status-tag">${status(b)}</span>${b.genres.map((g) => `<span class="genre-tag">${e(g)}</span>`).join("")}`;
const readingGuide = (b) => b.readingGuide
  ? `<section class="reading-guide" aria-label="題材と読み味"><p class="reading-guide-title">${e(b.readingGuide.label)}</p><dl><div><dt>物語の軸</dt><dd>${e(b.readingGuide.focus)}</dd></div><div><dt>読み味</dt><dd>${e(b.readingGuide.tone)}</dd></div></dl></section>`
  : "";
const dateLabel = (date) => date.replaceAll("-", ".");
const editionOrder = (id) =>
  allEditions
    .filter((book) => book.id === id)
    .sort((a, b) => {
      if (!a.edition) return -1;
      if (!b.edition) return 1;
      return a.edition.localeCompare(b.edition);
    });
const revisionName = (book, versions = editionOrder(book.id)) => {
  if (!book.edition) return "初版";
  const namedRevision = book.editionLabel?.match(/第[一二三四五六七八九十百〇零0-9]+改稿版/u);
  if (namedRevision) return namedRevision[0];
  const revisions = versions.filter((version) => version.edition);
  const index = revisions.findIndex((version) => version.edition === book.edition);
  const labels = ["第一", "第二", "第三", "第四", "第五", "第六", "第七", "第八", "第九", "第十"];
  return index >= 0 && index < labels.length
    ? `${labels[index]}改稿版`
    : book.editionLabel || "改稿版";
};
const editionSwitcher = (book, compact = false) => {
  const versions = editionOrder(book.id);
  if (versions.length < 2) return "";
  const latest = versions.find((version) => !version.archived) || versions.at(-1);
  const name = revisionName(book, versions);
  const lock = book.archived ? `<form class="archive-lock" method="post" action="${url("archive-access/logout")}"><button type="submit">旧版の閲覧を終了する</button></form>` : "";
  if (compact) {
    return `<p class="reader-edition"><span class="edition-chip ${book.archived ? "archive" : "latest"}">${book.archived ? "旧版" : "最新版"}</span><strong>${e(name)}</strong><a href="${bookUrl(book)}#editions">版を確認する →</a></p>${lock}`;
  }
  const options = versions
    .filter((version) => version !== book)
    .map((version) => {
      const targetName = revisionName(version, versions);
      const suffix = version === latest ? "（最新版）" : "";
      return `<option value="${e(bookUrl(version))}">${e(targetName)}${suffix} · ${e(dateLabel(version.updatedAt || version.publishedAt))}</option>`;
    })
    .join("");
  return `<nav class="edition-switcher" id="editions" aria-label="版を選ぶ"><div class="edition-current"><span class="edition-chip ${book.archived ? "archive" : "latest"}">${book.archived ? "旧版" : "最新版"}</span><div><strong>${e(name)}</strong><small>${e(dateLabel(book.updatedAt || book.publishedAt))}</small></div>${book.archived && latest ? `<a class="edition-latest-link" href="${bookUrl(latest)}">最新版へ戻る →</a>` : ""}</div><div class="edition-picker"><label for="edition-select">別の版を読む</label><select id="edition-select" aria-describedby="edition-note"><option value="">版を選択して移動</option>${options}</select></div><p class="edition-note" id="edition-note">旧版の閲覧にはパスワードが必要です。</p>${lock}</nav>`;
};
const portalLinks = ({ includeHome = true } = {}) => [
  ['', 'YU-ZORAトップ'], ['games/', 'GAMES'], ['tools/', 'TOOLS'],
  ['bookshelf/', 'BOOKS'], ['others/', 'OTHERS'], ['about/', 'ABOUT'],
].filter(([route]) => includeHome || route).map(([route, label]) => `<a href="${e(new URL(route, config.portalUrl).href)}"${route === 'bookshelf/' ? ' aria-current="location"' : ''}>${label}</a>`).join('');
const portalHeader = () => `<header class="portal-header"><div class="portal-header-inner"><a class="portal-brand" href="${e(config.portalUrl)}" aria-label="YU-ZORAトップ"><span class="portal-brand-dot" aria-hidden="true"></span>YU-ZORA</a><nav class="portal-nav" aria-label="メインナビゲーション">${portalLinks({ includeHome:false })}</nav></div></header>`;
const policyNav = (className = 'book-policy-nav') => `<nav class="${className}" aria-label="運営情報・ポリシー">${[['about/', '運営者情報'], ['privacy/', 'プライバシー'], ['terms/', '利用規約'], ['disclaimer/', '免責事項'], ['contact/', 'お問い合わせ']].map(([route, label]) => `<a href="${e(new URL(route, config.portalUrl).href)}">${label}</a>`).join('')}</nav>`;
const footer = () =>
  `<footer class="site-footer wrap"><a class="footer-brand" href="${url("")}">${icon}<span>BOOKS<small>YU-ZORA</small></span></a><p>ChatGPTで執筆し、添削・改稿を重ねた小説を公開しています。</p><a href="${e(config.portalUrl)}">YU-ZORA PORTAL <span aria-hidden="true">↗</span></a><nav class="book-site-nav" aria-label="YU-ZORAサイトナビゲーション">${portalLinks()}</nav>${policyNav()}<small>© YU-ZORA · 作品の無断転載はご遠慮ください。</small></footer>`;
const header = () =>
  `${portalHeader()}<nav class="bookshelf-subnav" aria-label="BOOKSナビゲーション"><div class="wrap"><a class="bookshelf-title" href="${url("")}">BOOKS</a><div><a href="${url("#library")}">作品一覧</a><a href="${url("#about")}">掲載作品について</a></div></div></nav>`;
const homeIntro = `<aside class="home-trial-notice" aria-label="小説の執筆について"><div class="yu-section-frame"><strong>${authorshipNotice}</strong><p>※AIに自分を驚かせる小説を書かせたかったのですが、まだまだ試作段階です。</p></div></aside>
<header class="yu-section-intro"><div class="yu-section-frame"><h1 class="yu-section-title">BOOKS</h1><p class="yu-section-lead">ミステリーを中心に小説を公開しています。気になる作品からお読みください。</p></div></header>
<div class="yu-section-toolbar"><div class="yu-section-frame"><nav class="yu-section-links" aria-label="BOOKS内のナビゲーション"><a href="${url("#library")}">作品一覧</a><a href="${url("#about")}">掲載作品について</a></nav></div></div>`;
function page({
  title,
  description = config.description,
  content,
  route = "",
  reader = false,
  shareBook = null,
  chapter = null,
  noindex = Boolean(shareBook?.archived),
  attributes = "",
}) {
  const editionLabel = shareBook?.archived ? `（${shareBook.editionLabel || "初版"}）` : "";
  const finalTitle = `${title}${editionLabel} | YU-ZORA`;
  const canonical = origin && !noindex ? `${origin}${url(route)}` : "";
  const structured = canonical ? searchData({ title:finalTitle, description, route, book:shareBook, chapter }) : "";
  const shareImage = `${origin}${url(socialImagePath(shareBook))}`;
  const shareAlt = shareBook ? `${shareBook.title}の${shareBook.socialImage ? "紹介イラスト" : "表紙"}` : "小説の紹介バナー";
  return `<!doctype html><html lang="ja"${reader ? ' data-reader="true"' : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${e(description)}"><meta name="theme-color" content="#111b2c"><title>${e(finalTitle)}</title><meta name="robots" content="${noindex ? "noindex,follow,noarchive" : "index,follow"}"><meta property="og:title" content="${e(finalTitle)}"><meta property="og:description" content="${e(description)}"><meta property="og:type" content="${reader ? "article" : "website"}">${canonical ? `<link rel="canonical" href="${e(canonical)}"><meta property="og:url" content="${e(canonical)}">` : ""}<meta property="og:site_name" content="YU-ZORA"><meta property="og:locale" content="ja_JP"><meta property="og:image" content="${e(shareImage)}"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${e(shareAlt)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${e(finalTitle)}"><meta name="twitter:description" content="${e(description)}"><meta name="twitter:image" content="${e(shareImage)}"><meta name="twitter:image:alt" content="${e(shareAlt)}"><link rel="icon" href="${url("assets/favicon.svg")}" type="image/svg+xml">${reader ? `<script>try{const s=JSON.parse(localStorage.getItem('yuzora:bookshelf:preferences:v1')||'{}');if(['paper','white','night'].includes(s.theme))document.documentElement.dataset.theme=s.theme;if([18,20,23,26].includes(s.font))document.documentElement.style.setProperty('--reading-size',s.font+'px')}catch{}</script>` : ""}<link rel="stylesheet" href="${url("assets/styles.css")}"><link rel="stylesheet" href="${url("assets/portal-shell.css")}">${route === "" && !reader ? `<link rel="stylesheet" href="${e(new URL("assets/portal-section.css", config.portalUrl).href)}">` : ""}<script type="module" src="${url(reader ? "assets/reader.js" : "assets/site.js")}"></script>${structured}</head><body ${attributes}><a class="skip-link" href="#main">本文へ移動</a>${content}</body></html>`;
}
// Public book data is emitted in the initial HTML; archived manuscripts stay out of search.
function searchData({ title, description, route, book, chapter }) {
  const absolute = (route) => `${origin}${url(route)}`;
  const canonical = absolute(route);
  const crumbs = [
    { name:"YU-ZORA", item:config.portalUrl },
    { name:"BOOKS", item:absolute("") },
    ...(book ? [{ name:book.title, item:absolute(bookPath(book)) }] : []),
    ...(chapter ? [{ name:chapter.title, item:canonical }] : [])
  ];
  const breadcrumb = {
    "@type":"BreadcrumbList", "@id":`${canonical}#breadcrumb`,
    itemListElement:crumbs.map((item, index) => ({ "@type":"ListItem", position:index + 1, ...item }))
  };
  const graph = [breadcrumb];
  let entity;
  if (book) {
    const bookId = `${absolute(bookPath(book))}#book`;
    graph.push({
      "@type":"Book", "@id":bookId, name:book.title, description:book.description,
      url:absolute(bookPath(book)), image:absolute(socialImagePath(book)),
      inLanguage:"ja", bookFormat:"https://schema.org/EBook", genre:book.genres,
      datePublished:book.publishedAt, dateModified:book.updatedAt,
      isAccessibleForFree:true, creditText:projectNotice
    });
    entity = bookId;
    if (chapter) {
      entity = `${canonical}#chapter`;
      graph.push({ "@type":"Chapter", "@id":entity, name:chapter.title, position:chapter.number,
        url:canonical, inLanguage:"ja", isPartOf:{ "@id":bookId }, isAccessibleForFree:true });
    }
  } else {
    entity = `${canonical}#collection`;
    graph.push({ "@type":"ItemList", "@id":entity, numberOfItems:books.length,
      itemListElement:books.map((book, index) => ({ "@type":"ListItem", position:index + 1,
        item:{ "@type":"Book", name:book.title, url:absolute(bookPath(book)), image:absolute(socialImagePath(book)) } })) });
  }
  graph.push({ "@type":book ? "WebPage" : "CollectionPage", "@id":`${canonical}#webpage`,
    name:title, description, url:canonical, inLanguage:"ja", breadcrumb:{ "@id":breadcrumb["@id"] },
    mainEntity:{ "@id":entity }, isPartOf:{ "@id":new URL("#website", config.portalUrl).href } });
  return `<script type="application/ld+json">${JSON.stringify({ "@context":"https://schema.org", "@graph":graph }).replaceAll("<", "\\u003c")}</script>`;
}
async function write(name, text) {
  const f = path.join(dist, name);
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, text, "utf8");
}
const allGenres = [...new Set(books.flatMap((b) => b.genres))];
const pad = (n) => String(n).padStart(2, "0");
// The shelf lists new releases first. Page through the same editions in reading order.
const featuredBooks = books.slice().reverse().map((book, index) => ({
  id: book.id, title: book.title, description: book.description, publishedAt: book.publishedAt,
  label: book.featureLabel || book.genres[0] || "小説",
  position: pad(index + 1), tone: ((Number(book.number) || index + 1) - 1) % 4,
  ...featuredOpening(book.chapters[0]),
  cover: asset(book, book.cover),
  banner: book.featuredBanner ? asset(book, book.featuredBanner) : null,
  read: readUrl(book), detail: bookUrl(book),
  meta: `${status(book)} ／ ${book.contentsLabel || `全${book.chapters.length}章`} ／ 約${(book.charCount / 10000).toFixed(1)}万字`,
}));
function renderFeaturedBook(book, source = "client") {
  const arrow = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M14 5 7 12l7 7"/></svg>';
  return `<section class="hero wrap" id="featured-book" data-featured-source="${source}" data-book="${e(book.id)}" data-tone="${book.tone}" aria-labelledby="featured-title">
  <div class="spread-copy">
    <div class="spread-heading">
      <p class="spread-label"><svg aria-hidden="true" viewBox="0 0 16 19"><path d="M2 1h12v17l-6-4-6 4Z" fill="currentColor"/></svg><span>書き出しから</span><span data-featured="label">${e(book.label)}</span></p>
      <div class="spread-controls" role="group" aria-label="作品を切り替える" hidden>
        <button type="button" data-step="-1" aria-label="前の作品">${arrow}</button>
        <span><b data-featured="position">${book.position}</b> / ${pad(featuredBooks.length)}</span>
        <button type="button" data-step="1" aria-label="次の作品">${arrow}</button>
      </div>
    </div>
    <h2 id="featured-title" data-featured="title" aria-live="polite" aria-atomic="true">${e(book.title)}</h2>
    <p class="spread-meta" data-featured="meta">${e(book.meta)}</p>
    <p class="spread-blurb" data-featured="description">${e(book.description)}</p>
    <div class="spread-links">
      <a data-featured="read" href="${e(book.read)}">物語を読む <span aria-hidden="true">→</span></a>
      <a data-featured="detail" href="${e(book.detail)}">作品について</a>
    </div>
  </div>
  <div class="spread-leaf">
    <a class="spread-plate" data-featured="art" data-artwork="${book.banner ? "banner" : "cover"}" href="${e(book.detail)}" aria-label="${e(book.title)}の作品紹介"><img data-featured="cover" src="${e(book.banner || book.cover)}" width="${book.banner ? 1200 : 480}" height="${book.banner ? 630 : 680}" alt="${e(book.title)}の${book.banner ? "紹介イラスト" : "表紙"}" fetchpriority="high"></a>
    <figure class="spread-excerpt"><blockquote data-featured="opening">${e(book.opening)}</blockquote><figcaption data-featured="credit">${e(book.credit)}</figcaption></figure>
    <span class="spread-page" aria-hidden="true">1</span>
  </div>
</section>`;
}
await fs.writeFile(path.join(root, "worker/generated/featured-books.json"), JSON.stringify(featuredBooks.map((book) => ({
  id: book.id, publishedAt: book.publishedAt, html: renderFeaturedBook(book, "server"),
}))) + "\n");
const defaultId = books.find((book) => book.featured)?.id;
const featured = featuredBooks.find((book) => book.id === defaultId) || featuredBooks.at(-1);
const hero = featured
  ? `${renderFeaturedBook(featured)}<script type="application/json" id="featured-books-data">${JSON.stringify(featuredBooks).replaceAll("<", "\\u003c")}</script>`
  : "";
const cards = books
  .map(
    (b) =>
      `<article class="book-card" data-book="${b.id}" data-search="${e([b.title, b.reading, b.description, ...Object.values(b.readingGuide || {}), ...b.genres, ...b.tags].join(" "))}" data-genres="${e(b.genres.join("|"))}" data-status="${b.status}"><a class="card-cover" href="${bookUrl(b)}" tabindex="-1" aria-hidden="true"><img src="${asset(b, b.cover)}" width="480" height="680" alt="" loading="lazy"></a><div class="card-body"><div class="tags">${tags(b)}</div>${b.readingGuide ? `<p class="card-angle">${e(b.readingGuide.label)}</p>` : ""}<h3><a href="${bookUrl(b)}">${e(b.title)}</a></h3><p>${e(b.description)}</p>${b.readingGuide ? `<p class="card-reading-note"><span>読み味</span>${e(b.readingGuide.tone)}</p>` : ""}<div class="card-bottom"><span>${contentsLabel(b)} · 約${(b.charCount / 10000).toFixed(1)}万字</span><a href="${bookUrl(b)}" class="card-link" aria-label="${e(b.title)}の作品紹介へ">作品をひらく <span aria-hidden="true">↗</span></a></div></div></article>`,
  )
  .join("");
await write(
  "index.html",
  page({
    title: "BOOKS - 小説・読みもの",
    content: `${portalHeader()}<main id="main" class="books-index-page">${homeIntro}${hero}<section class="continue-section wrap" id="continue-reading" hidden aria-label="読みかけの本"><div class="continue-mark" aria-hidden="true">▱</div><div><span class="eyebrow">YOUR BOOKMARK</span><h2 id="continue-title"></h2><p id="continue-position"></p></div><a class="button button-outline" id="continue-link" href="${url("#library")}">続きを読む →</a></section><section class="library wrap" id="library" aria-labelledby="library-title"><div class="section-heading"><div><p class="eyebrow">THE COLLECTION</p><h2 id="library-title">掲載作品<span class="count">${String(books.length).padStart(2, "0")}</span></h2></div><p>記録、捜査、劇場、友情。題材と読み味から、気になる一冊を。</p></div><form class="search-form" role="search"><label class="search-box"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/></svg><input type="search" id="search" name="q" placeholder="タイトル・キーワードで探す" aria-label="タイトル・キーワードで探す" autocomplete="off"><button type="button" id="clear-search" aria-label="検索をクリア" hidden>×</button></label><label class="filter-select"><span>ジャンル</span><select id="genre" name="genre"><option value="">すべて</option>${allGenres.map((g) => `<option>${e(g)}</option>`).join("")}</select></label></form><div class="result-meta"><span id="result-count" role="status" aria-live="polite">${books.length}作品</span><span>すべて無料で読めます</span></div><div class="book-grid">${cards}</div><div class="empty-state" id="empty-state" hidden><h3>該当する作品がありません</h3><p>別のキーワードで探してみてください。</p><button class="button button-outline" id="reset-search" type="button">検索条件をリセット</button></div></section><section class="about-section" id="about"><div class="wrap about-grid"><div><p class="eyebrow">ABOUT BOOKS</p><h2>掲載作品について</h2></div><div><p>ChatGPTが執筆した小説を公開し、添削・改稿を続けています。掲載作品の本文やあらすじ、登場人物から、それぞれの物語をお楽しみください。</p><p class="about-note">作品は無料で読めます。読んだ位置を利用中のブラウザに保存し、続きから読み始められます。読書ページでは文字の大きさと背景色を変更できます。</p></div></div></section></main>${footer()}`,
    attributes: `data-base="${base}"`,
  }),
);
for (const b of allEditions) {
  const editionNotice = editionSwitcher(b);
  const readerEditionNotice = editionSwitcher(b, true);
  const credit = b.archived ? '' : `<p class="book-authorship">${authorshipNotice}</p>`;
  const revisionNote = ["001", "002", "003", "004"].includes(b.number)
    ? `<br>${e(projectNotice)}`
    : "";
  const toc = b.chapters
    .map(
      (c) =>
        `<li><a href="${readUrl(b, c.number)}"><span class="toc-number">${c.key}</span><span>${e(c.title.replace(/^第.+?章　/, ""))}</span><span aria-hidden="true">→</span></a></li>`,
    )
    .join("");
  const detail = `${header()}<main id="main" class="wrap detail-main"><nav class="breadcrumb" aria-label="パンくず"><a href="${url("")}">BOOKS</a><span aria-hidden="true">／</span><span>${e(b.title)}</span></nav><section class="detail-hero"><div class="detail-cover"><img src="${asset(b, b.cover)}" width="480" height="680" alt="${e(b.title)}の表紙"></div><div class="detail-heading"><p class="eyebrow">VOLUME ${e(b.number || "")} · CHATGPT EXPERIMENT</p><div class="tags">${tags(b)}</div><h1>${e(b.title)}</h1><p class="subtitle">${e(b.subtitle || "")}</p>${credit}<div class="detail-reading-actions"><a class="button button-dark" href="${readUrl(b)}">${e(b.startLabel || "はじめから読む")} <span aria-hidden="true">→</span></a><a class="button button-outline detail-resume" data-resume="${b.id}:${b.edition || ""}" href="${readUrl(b)}" hidden>続きから読む →</a></div></div><div class="detail-copy">${editionNotice}<p>${e(b.description)}</p>${readingGuide(b)}<dl class="book-facts"><div><dt>長さ</dt><dd>${b.charCount.toLocaleString("ja-JP")}字</dd></div><div><dt>収録</dt><dd>${contentsLabel(b)}</dd></div><div><dt>初回掲載</dt><dd><time datetime="${b.publishedAt}">${dateLabel(b.publishedAt)}</time></dd></div>${b.updatedAt !== b.publishedAt ? `<div><dt>最終更新</dt><dd><time datetime="${b.updatedAt}">${dateLabel(b.updatedAt)}</time></dd></div>` : ""}</dl><div class="book-keywords">${b.tags.map((t) => `<span>#${e(t)}</span>`).join("")}</div></div></section><div class="detail-columns"><div><section class="synopsis"><p class="eyebrow">STORY</p><h2>この物語について</h2>${b.intro.map((p) => `<p>${e(p)}</p>`).join("")}</section>${renderCast(b)}<p class="fiction-note">本作はフィクションです。人物・団体・事件は架空です。${b.portrait || b.characters.some((c) => c.portrait) ? "<br>人物画は画像生成を使用しています。" : ""}${revisionNote}</p><a class="download-link" href="${bookUrl(b)}full.txt" download>全文をテキストで保存 ↓</a></div><section class="detail-toc" aria-labelledby="toc-title"><div class="section-heading"><h2 id="toc-title">目次</h2><span>${contentsLabel(b)}</span></div><ol class="toc-list">${toc}</ol></section></div></main>${footer()}`;
  await write(
    `${bookPath(b)}index.html`,
    page({
      title: `${b.title} - ${b.genres.includes('ミステリー') ? 'ミステリー小説' : '小説'}`,
      description: `『${b.title}』の作品紹介・目次。${b.description}`,
      shareBook: b,
      route: bookPath(b),
      content: detail,
      attributes: `data-base="${base}"`,
    }),
  );
  await write(
    `${bookPath(b)}full.txt`,
    b.title +
      "\n\n" +
      b.chapters
        .map(
          (c) =>
            c.title +
            "\n\n" +
            c.body.replace(/^> ?/gm, "").replace(/\*\*/g, ""),
        )
        .join("\n\n\n") +
      "\n",
  );
  for (const c of b.chapters) {
    const next = b.chapters[c.number],
      prev = b.chapters[c.number - 2];
    let paragraph = 0;
    let body = renderMarkdown(c.body).replace(
      /<p>/g,
      () => `<p id="p${String(paragraph++).padStart(3, "0")}">`,
    );
    for (const f of (b.illustrations || []).filter((f) => f.chapter === c.number && f.position === "inline")) {
      const paragraphs = [...body.matchAll(/<p id="p\d+">[\s\S]*?<\/p>/g)].filter((m) => m[0].includes(e(f.afterParagraph)));
      if (!f.afterParagraph || paragraphs.length !== 1) throw new Error(`${b.id}: illustration anchor must match one paragraph`);
      const markup = `<details class="reader-figure inline-figure" open><summary>${e(f.alt)} <span aria-hidden="true">（開く／閉じる）</span></summary><figure><img src="${asset(b, f.file)}" alt="${e(f.alt)}" loading="lazy"><figcaption>${e(f.caption)} <a href="${asset(b, f.file)}" target="_blank" rel="noopener">大きな画像を開く ↗</a></figcaption></figure></details>`;
      body = body.replace(paragraphs[0][0], paragraphs[0][0] + markup);
    }
    const images = (position) => (b.illustrations || [])
      .filter((f) => f.chapter === c.number && (f.position || "before") === position)
      .map(
        (f) =>
          `<details class="reader-figure"><summary>${e(f.alt)}を見る <span aria-hidden="true">＋</span></summary><figure><img src="${asset(b, f.file)}" alt="${e(f.alt)}" loading="lazy"><figcaption>${e(f.caption)} <a href="${asset(b, f.file)}" target="_blank" rel="noopener">大きな画像を開く ↗</a></figcaption></figure></details>`,
      )
      .join("");
    const content = `${portalHeader()}<header class="reader-header"><a class="reader-back" href="${bookUrl(b)}"><span aria-hidden="true">←</span><span>${e(b.title)}</span></a><div class="reader-tools"><button data-dialog="contents" type="button">目次</button><button data-dialog="preferences" type="button" aria-label="文字サイズと配色の設定"><span aria-hidden="true">Aa</span><span class="tool-label">表示設定</span></button></div></header><div class="reading-progress" aria-hidden="true"><span id="progress-bar"></span></div><main id="main" class="reading-main"><div class="chapter-heading">${readerEditionNotice}<p class="eyebrow">CHAPTER ${c.key} <span>／ ${b.chapters.length}</span></p><h1>${e(c.title)}</h1>${credit}</div>${images("before")}<article class="prose" id="prose">${body}</article>${images("after")}<nav class="reader-next" aria-label="前後の章">${next ? `<span class="eyebrow">NEXT CHAPTER</span><a class="next-chapter" href="${readUrl(b, next.number)}"><span>${e(next.title)}</span><span aria-hidden="true">→</span></a>` : `<p class="finished-message">${b.status === "completed" ? `『${e(b.title)}』を、最後まで。<br>お読みいただき、ありがとうございました。` : "公開中の章はここまでです。<br>次の更新をお待ちください。"}</p><a class="button button-dark" href="${url("")}">BOOKSに戻る →</a>`}<div class="reader-secondary">${prev ? `<a href="${readUrl(b, prev.number)}">← 前の章</a>` : "<span></span>"}<a href="${bookUrl(b)}">作品紹介に戻る</a><span>${c.number} / ${b.chapters.length}</span></div></nav><p class="reading-notice" id="save-notice" aria-live="polite">読んだ位置は、このブラウザに自動で保存されます。</p></main><footer class="reader-policy-footer"><nav class="book-site-nav" aria-label="YU-ZORAサイトナビゲーション">${portalLinks()}</nav>${policyNav()}</footer><dialog id="contents" aria-labelledby="contents-title"><div class="dialog-heading"><h2 id="contents-title">目次</h2><button data-close type="button" aria-label="目次を閉じる">×</button></div><p class="dialog-book">${e(b.title)}</p><ol class="toc-list">${b.chapters.map((ch) => `<li><a ${ch.number === c.number ? 'aria-current="page"' : ""} href="${readUrl(b, ch.number)}"><span class="toc-number">${ch.key}</span><span>${e(ch.title.replace(/^第.+?章　/, ""))}</span>${ch.number === c.number ? '<span class="current-label">読書中</span>' : '<span aria-hidden="true">→</span>'}</a></li>`).join("")}</ol></dialog><dialog id="preferences" aria-labelledby="preferences-title"><div class="dialog-heading"><h2 id="preferences-title">読みやすく整える</h2><button data-close type="button" aria-label="表示設定を閉じる">×</button></div><fieldset><legend>文字の大きさ</legend><div class="setting-options">${[
      [18, "小"],
      [20, "標準"],
      [23, "大"],
      [26, "特大"],
    ]
      .map(
        ([v, l]) =>
          `<label><input type="radio" name="font" value="${v}"${v === 20 ? " checked" : ""}><span>${l}</span></label>`,
      )
      .join(
        "",
      )}</div></fieldset><fieldset><legend>背景の色</legend><div class="setting-options">${[
      ["paper", "生成り"],
      ["white", "白"],
      ["night", "夜"],
    ]
      .map(
        ([v, l]) =>
          `<label><input type="radio" name="theme" value="${v}"${v === "paper" ? " checked" : ""}><span class="theme-swatch theme-${v}">${l}</span></label>`,
      )
      .join(
        "",
      )}</div></fieldset><p class="settings-note">設定と読んだ位置はこのブラウザだけに保存されます。別の端末には同期されません。</p><button class="button button-outline" type="button" id="reset-preferences">表示設定を初期値に戻す</button></dialog>`;
    await write(
      `${readPath(b)}${c.key}.html`,
      page({
        title: `${c.title} - ${b.title}`,
        description: `『${b.title}』${c.title}の本文。${b.subtitle || ""} ${b.description}`,
        chapter: c,
        route: `${readPath(b)}${c.key}.html`,
        content,
        reader: true,
        shareBook: b,
        attributes: `data-base="${base}" data-book="${b.id}" data-edition="${b.edition || ""}" data-chapter="${c.key}" data-total="${b.chapters.length}"`,
      }),
    );
  }
}
await write(
  "assets/catalog.json",
  JSON.stringify(
    allEditions.map((b) => ({
      id: b.id,
      edition: b.edition || "",
      title: b.title + (b.archived ? `（${b.editionLabel || "初版"}）` : ""),
      chapters: b.chapters.map((c) => ({ key: c.key, title: c.title })),
      href: bookUrl(b),
      readBase: url(readPath(b)),
    })),
  ),
);
await write(
  "activity.json",
  JSON.stringify(await buildActivity(books, { root, base, siteUrl }), null, 2) + "\n",
);
await write(
  "404.html",
  page({
    title: "ページが見つかりません - BOOKS",
    description: "指定された作品や章が見つかりません。BOOKSの作品一覧から読みたい小説をお探しください。",
    route: "404.html",
    noindex: true,
    content: `${header()}<main id="main" class="wrap not-found"><p class="eyebrow">404 / PAGE NOT FOUND</p><h1>そのページは、<br>見つかりませんでした。</h1><p>アドレスが変わったか、公開されていないようです。</p><a href="${url("")}" class="button button-dark">BOOKSに戻る →</a></main>${footer()}`,
  }),
);
if (origin) {
  const latestDate = books.map(b => b.updatedAt || b.publishedAt).filter(Boolean).sort().at(-1);
  const paths = [
    { route:"", modified:latestDate },
    ...books.flatMap((b) => [
      { route:bookPath(b), modified:b.updatedAt || b.publishedAt },
      ...b.chapters.map((c) => ({ route:`${readPath(b)}${c.key}.html`, modified:b.updatedAt || b.publishedAt })),
    ]),
  ];
  await write(
    "sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${e(origin + url(p.route))}</loc>${p.modified ? `<lastmod>${e(p.modified.slice(0, 10))}</lastmod>` : ""}</url>`).join("")}</urlset>`,
  );
}
await write(
  "build-info.json",
  JSON.stringify(
    {
      base,
      archives: archivedBooks.map((b) => ({ id: b.id, chapters: b.chapters.length })),
      books: books.map((b) => ({
        id: b.id,
        chapters: b.chapters.length,
        characters: b.charCount,
      })),
    },
    null,
    2,
  ),
);
console.log(
  `Built ${books.length} book(s), ${books.reduce((n, b) => n + b.chapters.length, 0)} chapters → dist${base === "/" ? " (root)" : ` (mount ${base})`}`,
);
