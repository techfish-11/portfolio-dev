// microCMS の記事から /blog/ 以下の静的HTMLを生成する。
// APIキーはビルド時にだけ使い、公開されるファイルには含めない。
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as cheerio from "cheerio";
import hljs from "highlight.js";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const SITE = "https://techfish.dev";
const SITE_NAME = "さかなのサイト";
const BLOG_DESCRIPTION = "サーバーやネットワーク、開発のことを書いています。";
const LATEST_COUNT = 3;
const SEARCH_THRESHOLD = 6;
const LEAD_THRESHOLD = 3;
const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/* ---------- 取得 ---------- */

async function fetchPosts() {
  const domain = process.env.MICROCMS_SERVICE_DOMAIN;
  const key = process.env.MICROCMS_API_KEY;
  const endpoint = process.env.MICROCMS_ENDPOINT || "blogs";
  if (!domain || !key) {
    throw new Error("MICROCMS_SERVICE_DOMAIN と MICROCMS_API_KEY を設定してください（.env.example を参照）。");
  }

  const posts = [];
  const limit = 50;
  for (let offset = 0; ; offset += limit) {
    const url = new URL(`https://${domain}.microcms.io/api/v1/${endpoint}`);
    url.search = new URLSearchParams({ limit, offset, orders: "-publishedAt" });
    const res = await fetch(url, {
      headers: { "X-MICROCMS-API-KEY": key },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`microCMS ${res.status}: ${await res.text()}`);
    const data = await res.json();
    if (!Array.isArray(data.contents)) {
      throw new Error(`「${endpoint}」はリスト形式のAPIではないようです。`);
    }
    posts.push(...data.contents);
    if (!data.contents.length || posts.length >= data.totalCount) return posts;
  }
}

/* ---------- 整形 ---------- */

const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const jsonLd = (data) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

// 日本時間の YYYY-MM-DD
const jstDate = (iso) => new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 10);
const longDate = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}年${m}月${d}日`;
};
const shortDate = (date) => date.slice(5).replace("-", ".");

const truncate = (text, max) => {
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : text;
};

const isCmsImage = (src) => /^https:\/\/images\.microcms-assets\.io\//.test(src ?? "");

// microCMS の画像APIで、画面幅に合ったサイズを配る
function responsiveImage(src, width) {
  if (!isCmsImage(src) || /\.(svg|gif)(\?|$)/i.test(src)) return null;
  const base = src.split("?")[0];
  const max = width ? Math.min(width, 1600) : 1600;
  const widths = [480, 800, 1200, 1600].filter((w) => w < max).concat(max);
  return {
    src: `${base}?w=${Math.min(max, 1200)}&fm=webp`,
    srcset: widths.map((w) => `${base}?w=${w}&fm=webp ${w}w`).join(", "),
  };
}

function highlight(code, language) {
  if (language && hljs.getLanguage(language)) {
    return hljs.highlight(code, { language, ignoreIllegals: true }).value;
  }
  return esc(code);
}

function renderBody(html) {
  const $ = cheerio.load(html, null, false);
  const toc = [];

  // ページのh1は記事タイトルだけにする
  $("h1").each((_, el) => { el.tagName = "h2"; });

  const usedIds = new Set();
  $("h2, h3").each((i, el) => {
    const $el = $(el);
    const text = $el.text().trim();
    if (!text) return;
    let id = $el.attr("id") || `section-${i + 1}`;
    while (usedIds.has(id)) id += "-";
    usedIds.add(id);
    $el.attr("id", id);
    toc.push({ id, text, level: el.tagName });
    $el.append(` <a class="heading-anchor" href="#${esc(encodeURIComponent(id))}" aria-label="${esc(`「${text}」へのリンク`)}">#</a>`);
  });

  $("pre").each((_, el) => {
    const $pre = $(el);
    const $code = $pre.children("code").first();
    const source = ($code.length ? $code : $pre).text().replace(/\n$/, "");
    const language = $code.attr("class")?.match(/language-([\w+#-]+)/)?.[1];
    const $wrap = $pre.parent("[data-filename]");
    const label = $wrap.attr("data-filename") || (language && language !== "plaintext" ? language : "");
    const block = `<div class="code-block"><div class="code-block__bar"><span>${esc(label)}</span><button type="button" data-copy-code hidden>コピー</button></div><pre tabindex="0"><code>${highlight(source, language)}</code></pre></div>`;
    ($wrap.length ? $wrap : $pre).replaceWith(block);
  });

  $("table").wrap('<div class="table-scroll" tabindex="0" role="region" aria-label="表"></div>');

  $("img").each((_, el) => {
    const $img = $(el);
    const original = $img.attr("src");
    const image = responsiveImage(original, Number($img.attr("width")) || 0);
    if (image) $img.attr({ ...image, sizes: "(max-width: 720px) calc(100vw - 2rem), 672px" });
    $img.attr({ loading: "lazy", decoding: "async", alt: $img.attr("alt") ?? "" });
    if (original && !$img.closest("a").length) {
      const label = $img.attr("alt") ? `${$img.attr("alt")}（原寸で開く）` : "画像を原寸で開く";
      $img.wrap(`<a class="image-link" href="${esc(original)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(label)}"></a>`);
    }
  });

  $("iframe").each((_, el) => {
    const $frame = $(el);
    if (!$frame.attr("loading")) $frame.attr("loading", "lazy");
    if (!$frame.attr("title")) $frame.attr("title", "埋め込みコンテンツ");
    const wrapped = /padding-bottom/.test($frame.parent().attr("style") ?? ""); // microCMSが比率を付けている場合
    if (!wrapped && /youtube(-nocookie)?\.com\/embed|player\.vimeo\.com/.test($frame.attr("src") ?? "")) $frame.addClass("embed-video");
  });

  $('a[href^="http"]').each((_, el) => {
    const $a = $(el);
    if (!$a.attr("href").startsWith(`${SITE}/`)) $a.attr({ target: "_blank", rel: "noopener noreferrer" });
  });

  return { html: $.html(), toc };
}

function normalize(raw) {
  if (!ID_PATTERN.test(raw.id) || raw.id === "category") throw new Error(`記事ID「${raw.id}」はURLに使えません。`);
  if (!raw.title) throw new Error(`記事「${raw.id}」にタイトルがありません。フィールドID「title」を確認してください。`);
  if (typeof raw.content !== "string") {
    throw new Error(`記事「${raw.id}」の本文を読めません。フィールドID「content」をリッチエディタにしてください。`);
  }

  // テキストの抽出では、段落の境目がくっつかないように空白を挟む
  const plain = cheerio.load(raw.content.replace(/<\/(p|h\d|li|pre|td|th|div)>|<br\s*\/?>/g, "$& "), null, false);
  plain("script, style").remove();
  const chars = plain.root().text().replace(/\s/g, "").length;
  plain("pre, h1, h2, h3, h4, h5, table, figure").remove();
  const text = plain.root().text().replace(/\s+/g, " ").trim();

  // カテゴリは「単一参照」「複数参照」のどちらでも受け付ける
  const categories = [raw.category ?? raw.categories ?? []].flat()
    .filter((c) => c?.id && c?.name)
    .map(({ id, name }) => {
      if (!ID_PATTERN.test(id)) throw new Error(`カテゴリID「${id}」はURLに使えません。`);
      return { id, name };
    });

  const publishedIso = raw.publishedAt ?? raw.createdAt;
  const updatedIso = raw.revisedAt ?? raw.updatedAt ?? publishedIso;
  return {
    id: raw.id,
    url: `/blog/${raw.id}/`,
    title: raw.title,
    description: raw.description?.trim() || truncate(text, 110),
    categories,
    eyecatch: raw.eyecatch?.url ? raw.eyecatch : null,
    publishedIso,
    updatedIso,
    date: jstDate(publishedIso),
    updated: jstDate(updatedIso),
    minutes: Math.max(1, Math.round(chars / 500)),
    ...renderBody(raw.content),
  };
}

/* ---------- テンプレート ---------- */

function page({ title, description, path, type = "website", image, head = "", main }) {
  const url = SITE + path;
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">

  <title>${esc(title)} | ${SITE_NAME}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
  <meta name="author" content="Sakana">
  <meta name="theme-color" content="#fafbf9" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#141c19" media="(prefers-color-scheme: dark)">
  <meta name="color-scheme" content="light dark">

  <link rel="canonical" href="${esc(url)}">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="alternate" type="application/rss+xml" title="${SITE_NAME} ブログ" href="/blog/feed.xml">

  <meta property="og:type" content="${type}">
  <meta property="og:locale" content="ja_JP">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(url)}">${image ? `\n  <meta property="og:image" content="${esc(image)}">` : ""}
  <meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">
${head}
  <link rel="preload" href="/images/bg.webp" as="image" type="image/webp">
  <link rel="stylesheet" href="/assets/site.css">
  <link rel="stylesheet" href="/assets/blog.css">
  <script src="/assets/blog.js" defer></script>
</head>

<body class="blog">
  <a class="skip-link" href="#main-content">本文へ移動</a>
  <header class="site-header">
    <a class="site-brand" href="/" aria-label="さかなのサイト ホーム">
      <img src="/favicon.ico" alt="" width="28" height="28" decoding="async">
      <span>さかなのサイト</span>
    </a>
    <nav class="site-nav" aria-label="メインナビゲーション">
      <a href="/#projects">プロジェクト</a>
      <a href="/#services">サービス</a>
      <a href="/blog/" aria-current="${path === "/blog/" ? "page" : "true"}">ブログ</a>
      <a href="/dn42/">DN42</a>
      <a href="/#contact">連絡先</a>
    </nav>
  </header>

  <main id="main-content" tabindex="-1">
${main}
  </main>

  <footer>
    <small>© 2026 Sakana</small>
    <nav aria-label="フッターナビゲーション"><a href="/">ホーム</a><a href="/blog/">ブログ</a><a href="/blog/feed.xml">RSS</a><a href="/dn42/">DN42</a><a href="/base64.html">Base64ツール</a><a href="/#links">相互リンク</a><a href="#main-content">ページ先頭へ</a></nav>
  </footer>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-7VX4RYVRDR"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());

  gtag('config', 'G-7VX4RYVRDR');
</script>
</body>
</html>
`;
}

const postItem = (post, lead = false) => {
  const names = post.categories.map((c) => c.name);
  const search = [post.title, post.description, ...names].join(" ").normalize("NFKC").toLowerCase();
  const image = post.eyecatch && (responsiveImage(post.eyecatch.url, post.eyecatch.width) ?? { src: post.eyecatch.url });
  const sizes = lead ? "(max-width: 700px) calc(100vw - 2rem), 440px" : "144px";
  return `        <li class="post-item${lead ? " post-item--lead" : ""}" data-search="${esc(search)}" data-vt-row="row-${post.id}">
          <a href="${post.url}">
            <time datetime="${post.date}" aria-label="${longDate(post.date)}">${lead ? longDate(post.date) : shortDate(post.date)}</time>
            <div class="post-item__body">
              <h3 data-vt="post-${post.id}">${esc(post.title)}</h3>
              ${post.description ? `<p>${esc(post.description)}</p>` : ""}
              ${names.length ? `<span class="post-item__category">${names.map(esc).join("・")}</span>` : ""}
            </div>
            ${image ? `<img data-vt="image-${post.id}" src="${esc(image.src)}"${image.srcset ? ` srcset="${esc(image.srcset)}" sizes="${sizes}"` : ""} alt="" ${lead ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">` : ""}
          </a>
        </li>`;
};

function listPage({ posts, categories, total, current }) {
  // 最新の記事は大きく見せる。カテゴリ別では年表だけにする
  const lead = !current && posts.length >= LEAD_THRESHOLD ? posts[0] : null;
  const years = Map.groupBy(lead ? posts.slice(1) : posts, (p) => p.date.slice(0, 4));
  const searchable = total >= SEARCH_THRESHOLD;
  const chips = [
    { name: "すべて", url: "/blog/", count: total, on: !current },
    ...categories.map((c) => ({ name: c.name, url: `/blog/category/${c.id}/`, count: c.count, on: c.id === current?.id })),
  ];

  const main = `    <div class="blog-head">
      <h1 data-vt="blog-title">${current ? esc(current.name) : "ブログ"}</h1>
      <p>${current ? `「${esc(current.name)}」の記事 ${posts.length}件` : BLOG_DESCRIPTION}</p>
    </div>
${categories.length || searchable ? `
    <div class="blog-tools">
      ${categories.length ? `<nav class="tabs" aria-label="カテゴリ">${chips.map((c) => `<a href="${c.url}"${c.on ? ' aria-current="page"' : ""}>${esc(c.name)}<span>${c.count}</span>${c.on ? '<i data-vt="tab-bar"></i>' : ""}</a>`).join("")}</nav>` : ""}
      ${searchable ? `<div class="blog-search" role="search" hidden><input type="search" placeholder="記事をさがす" aria-label="記事をさがす" autocomplete="off" enterkeyhint="search"></div>` : ""}
    </div>` : ""}
${searchable ? `    <p class="search-status" role="status"></p>` : ""}
${lead ? `
    <section class="post-lead" aria-label="最新の記事">
      <ul role="list">
${postItem(lead, true)}
      </ul>
    </section>` : ""}
${posts.length ? [...years].map(([year, items]) => `
    <section class="post-year" aria-labelledby="year-${year}">
      <h2 id="year-${year}">${year}</h2>
      <ol class="post-list" role="list">
${items.map((p) => postItem(p)).join("\n")}
      </ol>
    </section>`).join("") : `
    <p class="blog-empty">まだ記事はありません。最初の記事を準備しています。</p>`}`;

  return page({
    title: current ? `${current.name}の記事` : "ブログ",
    description: current ? `「${current.name}」の記事一覧です。` : BLOG_DESCRIPTION,
    path: current ? `/blog/category/${current.id}/` : "/blog/",
    main,
  });
}

function postPage(post, newer, older) {
  const hero = post.eyecatch;
  const heroImage = hero && (responsiveImage(hero.url, hero.width) ?? { src: hero.url });
  const ogImage = hero && (isCmsImage(hero.url) ? `${hero.url.split("?")[0]}?w=1200&h=630&fit=crop&fm=jpg` : hero.url);
  const hasToc = post.toc.length >= 2;
  const tocList = `<ol>${post.toc.map((t) => `<li class="toc__${t.level}"><a href="#${esc(encodeURIComponent(t.id))}">${esc(t.text)}</a></li>`).join("")}</ol>`;
  const shareUrl = `https://x.com/intent/post?${new URLSearchParams({ text: post.title, url: SITE + post.url })}`;

  const main = `    <article class="post${hasToc ? " post--toc" : ""}">
      <div class="post-head">
        <a class="back-link" href="/blog/"><span aria-hidden="true">←</span> ブログ一覧</a>
        <h1 data-vt="post-${post.id}" style="view-transition-name: post-${post.id}">${esc(post.title)}</h1>
        <div class="post-meta">
          <time datetime="${post.publishedIso}">${longDate(post.date)}</time>
          ${post.updated > post.date ? `<span>更新 <time datetime="${post.updatedIso}">${longDate(post.updated)}</time></span>` : ""}
          <span>約${post.minutes}分で読めます</span>
          ${post.categories.map((c) => `<a href="/blog/category/${c.id}/">${esc(c.name)}</a>`).join("\n          ")}
        </div>
      </div>
${hero ? `
      <img class="post-hero" data-vt="image-${post.id}" src="${esc(heroImage.src)}"${heroImage.srcset ? ` srcset="${esc(heroImage.srcset)}" sizes="(max-width: 1040px) calc(100vw - 2rem), 992px"` : ""}${hero.width && hero.height ? ` width="${hero.width}" height="${hero.height}"` : ""} alt="" fetchpriority="high">` : ""}
${hasToc ? `
      <details class="toc-mobile">
        <summary>目次</summary>
        <nav aria-label="目次">${tocList}</nav>
      </details>
      <aside class="toc">
        <nav aria-label="目次"><p>目次</p>${tocList}</nav>
      </aside>` : ""}

      <div class="post-body">
${post.html}
      </div>

      <div class="post-share">
        <a href="${esc(shareUrl)}" target="_blank" rel="noopener noreferrer">Xで共有</a>
        <button type="button" data-copy-link hidden>リンクをコピー</button>
      </div>
    </article>
${newer || older ? `
    <nav class="post-nav" aria-label="前後の記事">
      ${older ? `<a class="post-nav__older" href="${older.url}" rel="prev"><span>← 前の記事</span><strong>${esc(older.title)}</strong></a>` : ""}
      ${newer ? `<a class="post-nav__newer" href="${newer.url}" rel="next"><span>次の記事 →</span><strong>${esc(newer.title)}</strong></a>` : ""}
    </nav>` : ""}`;

  return page({
    title: post.title,
    description: post.description,
    path: post.url,
    type: "article",
    image: ogImage,
    head: `  <meta property="article:published_time" content="${post.publishedIso}">
  <meta property="article:modified_time" content="${post.updatedIso}">
  ${jsonLd({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    url: SITE + post.url,
    datePublished: post.publishedIso,
    dateModified: post.updatedIso,
    inLanguage: "ja-JP",
    ...(ogImage && { image: ogImage }),
    author: { "@type": "Person", "@id": `${SITE}/#person`, name: "Sakana", url: `${SITE}/` },
    isPartOf: { "@id": `${SITE}/#website` },
  })}
`,
    main,
  });
}

const feed = (posts) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${SITE_NAME} ブログ</title>
    <link>${SITE}/blog/</link>
    <description>${BLOG_DESCRIPTION}</description>
    <language>ja</language>
    <atom:link href="${SITE}/blog/feed.xml" rel="self" type="application/rss+xml"/>
${posts.slice(0, 20).map((p) => `    <item>
      <title>${esc(p.title)}</title>
      <link>${SITE}${p.url}</link>
      <guid isPermaLink="true">${SITE}${p.url}</guid>
      <pubDate>${new Date(p.publishedIso).toUTCString()}</pubDate>
      <description>${esc(p.description)}</description>
${p.categories.map((c) => `      <category>${esc(c.name)}</category>\n`).join("")}    </item>`).join("\n")}
  </channel>
</rss>
`;

const sitemap = (entries) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map(({ path, date }) => `  <url>
    <loc>${SITE}${path}</loc>${date ? `\n    <lastmod>${date}</lastmod>` : ""}
  </url>`).join("\n")}
</urlset>
`;

const latestSection = (posts) => posts.length ? `
    <section id="blog" aria-labelledby="blog-heading">
      <h2 id="blog-heading">最近の記事</h2>
      <ul class="latest-posts" role="list">
${posts.slice(0, LATEST_COUNT).map((p) => `        <li><a href="${p.url}"><time datetime="${p.date}">${p.date.replaceAll("-", ".")}</time><span style="view-transition-name: post-${p.id}">${esc(p.title)}</span></a></li>`).join("\n")}
      </ul>
      <p><a href="/blog/">記事をすべて見る</a></p>
    </section>
    ` : "";

/* ---------- 生成 ---------- */

export async function build({ out = ROOT, sample = false } = {}) {
  const raw = sample ? (await import("./sample-posts.mjs")).default : await fetchPosts();
  const posts = raw.map(normalize).sort((a, b) => new Date(b.publishedIso) - new Date(a.publishedIso));
  const total = posts.length;

  const byId = new Map();
  for (const c of posts.flatMap((p) => p.categories)) {
    const entry = byId.get(c.id) ?? { ...c, count: 0 };
    entry.count++;
    byId.set(c.id, entry);
  }
  const categories = [...byId.values()].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));

  // すべて組み立て終えてから書き込む。途中で失敗しても公開中のページは壊れない
  const files = new Map([
    ["blog/index.html", listPage({ posts, categories, total })],
    ["blog/feed.xml", feed(posts)],
    ["blog/sitemap.xml", sitemap([
      { path: "/blog/", date: posts.map((p) => p.updated).sort().at(-1) },
      ...posts.map((p) => ({ path: p.url, date: p.updated })),
    ])],
  ]);
  posts.forEach((post, i) => files.set(`blog/${post.id}/index.html`, postPage(post, posts[i - 1], posts[i + 1])));
  for (const current of categories) {
    const matched = posts.filter((p) => p.categories.some((c) => c.id === current.id));
    files.set(`blog/category/${current.id}/index.html`, listPage({ posts: matched, categories, total, current }));
  }

  const home = await readFile(join(ROOT, "index.html"), "utf8");
  const marker = /(<!-- blog:latest -->)[\s\S]*?(<!-- \/blog:latest -->)/;
  if (!marker.test(home)) throw new Error("index.html に blog:latest のコメントがありません。");
  files.set("index.html", home.replace(marker, (_, open, close) => open + latestSection(posts) + close));

  await rm(join(out, "blog"), { recursive: true, force: true });
  for (const [path, body] of files) {
    const target = join(out, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, body);
  }
  console.log(`${total}件の記事を生成しました。`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await build();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
