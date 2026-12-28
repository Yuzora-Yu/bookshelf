function visibleBooks(books, now) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  return books.filter((book) =>
    book.publishedAt <= today && !book.archived && !book.private && !book.draft &&
    book.published !== false && !book.unlisted && (!book.visibility || book.visibility === "public"),
  );
}

export function chooseFeaturedBook(books, random = Math.random, now = new Date()) {
  const visible = visibleBooks(books, now);
  if (!visible.length) return null;
  const value = random();
  const index = Number.isFinite(value) ? Math.min(visible.length - 1, Math.max(0, Math.floor(value * visible.length))) : 0;
  return visible[index];
}

export function applyFeaturedBook(section, book) {
  for (const name of ["title", "description", "label", "opening", "credit", "meta", "position"]) {
    for (const node of section.querySelectorAll(`[data-featured="${name}"]`)) node.textContent = book[name];
  }
  section.querySelector('[data-featured="read"]').setAttribute("href", book.read);
  section.querySelector('[data-featured="detail"]').setAttribute("href", book.detail);
  const art = section.querySelector('[data-featured="art"]');
  art.setAttribute("href", book.detail);
  art.setAttribute("aria-label", `${book.title}の作品紹介`);
  art.setAttribute("data-artwork", book.banner ? "banner" : "cover");
  const cover = section.querySelector('[data-featured="cover"]');
  cover.setAttribute("src", book.banner || book.cover);
  cover.setAttribute("alt", `${book.title}の${book.banner ? "紹介イラスト" : "表紙"}`);
  cover.setAttribute("width", book.banner ? "1200" : "480");
  cover.setAttribute("height", book.banner ? "630" : "680");
  section.dataset.tone = book.tone;
  section.dataset.book = book.id;
}

export function initializeFeaturedBook(root = document) {
  const section = root.querySelector("#featured-book");
  const source = root.querySelector("#featured-books-data");
  if (!section || !source) return;
  const serverSelected = section.dataset.featuredSource === "server";
  const controls = section.querySelector(".spread-controls");
  if (serverSelected && !controls) return;
  try {
    const books = JSON.parse(source.textContent);
    if (!Array.isArray(books)) return;
    if (!serverSelected) {
      const selected = chooseFeaturedBook(books);
      if (selected) applyFeaturedBook(section, selected);
    }
    if (!controls) return;
    const items = visibleBooks(books, new Date());
    let index = items.findIndex((item) => item.id === section.dataset.book);
    if (items.length < 2 || index === -1) return;
    const turn = (delta) => {
      index = (index + delta + items.length) % items.length;
      applyFeaturedBook(section, items[index]);
    };
    for (const button of controls.querySelectorAll("[data-step]")) {
      button.addEventListener("click", () => turn(Number(button.dataset.step)));
    }
    controls.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      turn(event.key === "ArrowLeft" ? -1 : 1);
    });
    controls.hidden = false;
  } catch {
    // The initial HTML keeps a complete reading link when enhancement is unavailable.
  }
}
