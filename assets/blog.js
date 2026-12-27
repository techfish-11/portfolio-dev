// なくても記事は読める。ページの切り替え・検索・コピー・目次の現在地を足す。
(() => {
  const root = document.documentElement;
  let page; // いま表示している中身のイベントをまとめて外すための AbortController

  /* ---------- 中身ごとの準備 ---------- */

  function init() {
    page?.abort();
    page = new AbortController();
    const { signal } = page;
    setupSearch(signal);
    setupCopy();
    setupToc(signal);
    const tab = document.querySelector(".tabs [aria-current]");
    if (tab) tab.parentElement.scrollLeft = tab.offsetLeft - 48;
  }

  function setupSearch(signal) {
    const box = document.querySelector(".blog-search");
    if (!box) return;
    const input = box.querySelector("input");
    const status = document.querySelector(".search-status");
    const items = [...document.querySelectorAll(".post-item")];
    const groups = [...document.querySelectorAll(".post-year, .post-lead")];

    const filter = () => {
      const words = input.value.normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
      let count = 0;
      for (const item of items) {
        item.hidden = !words.every((word) => item.dataset.search.includes(word));
        if (!item.hidden) count++;
      }
      for (const group of groups) group.hidden = !group.querySelector(".post-item:not([hidden])");
      status.textContent = !words.length ? "" : count
        ? `${count}件見つかりました`
        : `「${input.value.trim()}」に合う記事はありません。別の言葉でさがしてみてください。`;
    };
    // 記事から戻ったときに検索結果を保つ
    const update = () => {
      filter();
      history.replaceState({ ...history.state, q: input.value }, "");
    };

    box.hidden = false;
    input.value = history.state?.q ?? "";
    filter();
    input.addEventListener("input", update, { signal });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.isComposing || !input.value) return;
      event.preventDefault();
      input.value = "";
      update();
    }, { signal });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.("input, textarea")) return;
      event.preventDefault();
      input.focus();
    }, { signal });
  }

  function setupCopy() {
    if (!navigator.clipboard) return;
    const setup = (button, getText) => {
      const label = button.textContent;
      let timer;
      button.hidden = false;
      button.setAttribute("aria-live", "polite");
      button.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(getText());
          button.textContent = "コピーしました";
        } catch {
          button.textContent = "コピーできません";
        }
        clearTimeout(timer);
        timer = setTimeout(() => { button.textContent = label; }, 1800);
      });
    };
    for (const button of document.querySelectorAll("[data-copy-code]")) {
      setup(button, () => button.closest(".code-block").querySelector("code").textContent);
    }
    const share = document.querySelector("[data-copy-link]");
    if (share) setup(share, () => document.querySelector('link[rel="canonical"]').href);
  }

  function setupToc(signal) {
    const mobile = document.querySelector(".toc-mobile");
    mobile?.addEventListener("click", (event) => {
      if (event.target.closest("a")) mobile.open = false;
    }, { signal });

    const links = [...document.querySelectorAll(".toc a")];
    if (!links.length) return;
    const headings = links.map((link) => document.getElementById(decodeURIComponent(link.hash.slice(1))));
    let current;
    let queued = false;
    const update = () => {
      queued = false;
      if (signal.aborted) return;
      const atEnd = innerHeight + scrollY >= root.scrollHeight - 4;
      const next = atEnd
        ? links.length - 1
        : headings.findLastIndex((heading) => heading.getBoundingClientRect().top <= 120);
      if (next === current) return;
      links[current]?.removeAttribute("aria-current");
      links[next]?.setAttribute("aria-current", "true");
      current = next;
    };
    const request = () => {
      if (!queued) requestAnimationFrame(update);
      queued = true;
    };
    addEventListener("scroll", request, { passive: true, signal });
    addEventListener("resize", request, { signal });
    update();
  }

  /* ---------- ページの切り替え ----------
     ブログ内の移動では <main> だけを入れ替え、背景とヘッダーを残す */

  const cache = new Map();
  let shown = location.pathname;
  let latest = 0;

  const isList = (path) => path === "/blog/" || path.startsWith("/blog/category/");
  const isBlogPage = (url) =>
    url.origin === location.origin && url.pathname.startsWith("/blog/") && url.pathname.endsWith("/");

  function load(path) {
    if (!cache.has(path)) {
      const request = fetch(path).then((res) => {
        if (!res.ok) throw new Error(res.status);
        return res.text();
      });
      request.catch(() => cache.delete(path));
      cache.set(path, request);
    }
    return cache.get(path);
  }

  // 画面内の要素にだけ名前を付け、前後で同じ名前のものをつなげて動かす
  function nameParts(filtering) {
    const named = [];
    const add = (element, name) => {
      const { top, bottom, height } = element.getBoundingClientRect();
      if (!height || bottom < 0 || top > innerHeight) return;
      element.style.viewTransitionName = name;
      named.push(element);
    };
    for (const el of document.querySelectorAll("[data-vt]")) {
      el.style.viewTransitionName = "";
      add(el, el.dataset.vt);
    }
    if (filtering) for (const el of document.querySelectorAll("[data-vt-row]")) add(el, el.dataset.vtRow);
    return () => { for (const el of named) el.style.viewTransitionName = ""; };
  }

  function replaceContent(next) {
    const main = document.importNode(next.querySelector("main"), true);
    document.querySelector("main").replaceWith(main);
    // 差し込んだだけの script は動かないので、埋め込み用に作り直す
    for (const old of main.querySelectorAll("script")) {
      const script = document.createElement("script");
      for (const { name, value } of old.attributes) script.setAttribute(name, value);
      script.textContent = old.textContent;
      old.replaceWith(script);
    }
    for (const selector of ['link[rel="canonical"]', 'meta[name="description"]']) {
      document.querySelector(selector).replaceWith(document.importNode(next.querySelector(selector), true));
    }
    document.querySelector('.site-nav a[href="/blog/"]')
      .setAttribute("aria-current", shown === "/blog/" ? "page" : "true");
    return main;
  }

  async function go(url, { back = false, instant = false } = {}) {
    const id = ++latest;
    root.classList.add("is-loading");
    let next;
    try {
      next = new DOMParser().parseFromString(await load(url.pathname), "text/html");
      if (!next.querySelector("main")) throw new Error("no content");
    } catch {
      // うまくいかないときは普通の移動に任せる
      if (id !== latest) return;
      if (back) location.reload();
      else location.href = url.href;
      return;
    }
    if (id !== latest) return;
    root.classList.remove("is-loading");

    const filtering = isList(shown) && isList(url.pathname);
    let clear = () => {};
    const swap = () => {
      clear();
      const y = scrollY;
      shown = url.pathname;
      document.title = next.title;
      if (!back) {
        history.replaceState({ ...history.state, y }, "");
        history.pushState({}, "", url);
      }
      const main = replaceContent(next);
      init();

      const target = url.hash && document.getElementById(decodeURIComponent(url.hash.slice(1)));
      if (back) scrollTo({ top: history.state?.y ?? 0, behavior: "instant" });
      else if (target) target.scrollIntoView({ behavior: "instant" });
      else scrollTo({ top: filtering ? y : 0, behavior: "instant" });

      const focus = filtering ? main.querySelector(".tabs [aria-current]") ?? main : main;
      focus.focus({ preventScroll: true });
      return main;
    };

    if (!document.startViewTransition || instant) {
      swap();
      return;
    }
    root.classList.add("soft-nav");
    root.dataset.nav = filtering ? "filter" : "page";
    clear = nameParts(filtering);
    document.querySelector("main").style.viewTransitionName = "page-out";
    const transition = document.startViewTransition(() => {
      const main = swap();
      const clearNew = nameParts(filtering);
      main.style.viewTransitionName = "page-in";
      clear = () => {
        clearNew();
        main.style.viewTransitionName = "";
      };
    });
    transition.ready.catch(() => {});
    await transition.finished.catch(() => {});
    clear();
    if (id === latest) root.classList.remove("soft-nav");
  }

  const linkFrom = (event) => {
    const link = event.target.closest?.("a[href]");
    if (!link || link.target || link.hasAttribute("download")) return null;
    const url = new URL(link.href);
    return isBlogPage(url) ? url : null;
  };

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const url = linkFrom(event);
    if (!url) return;
    if (url.pathname === shown && url.hash) {
      // 目次などの移動はブラウザに任せ、戻る位置だけ残す
      history.replaceState({ ...history.state, y: scrollY }, "");
      return;
    }
    event.preventDefault();
    if (url.pathname === shown) scrollTo({ top: 0 });
    else go(url);
  });

  // 触れた時点で読み込み始め、押したらすぐ切り替わるようにする
  for (const type of ["pointerover", "focusin", "touchstart"]) {
    document.addEventListener(type, (event) => {
      const url = linkFrom(event);
      if (url && url.pathname !== shown) load(url.pathname).catch(() => {});
    }, { passive: true });
  }

  addEventListener("popstate", (event) => {
    const url = new URL(location.href);
    if (url.pathname !== shown) go(url, { back: true, instant: event.hasUAVisualTransition });
    else {
      latest++; // 読み込み中の移動を取り消す
      root.classList.remove("is-loading");
      if (history.state?.y !== undefined) scrollTo({ top: history.state.y, behavior: "instant" });
    }
  });

  /* 戻ったときのスクロール位置は、中身を入れ替えた後に自分で戻す */
  history.scrollRestoration = "manual";
  let scrollTimer;
  addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    const path = shown;
    scrollTimer = setTimeout(() => {
      if (path === shown && path === location.pathname) history.replaceState({ ...history.state, y: scrollY }, "");
    }, 120);
  }, { passive: true });

  init();
  if (history.state?.y) scrollTo({ top: history.state.y, behavior: "instant" });
})();
