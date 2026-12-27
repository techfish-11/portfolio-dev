// `npm run preview:sample` 用の見本。microCMS のレスポンスと同じ形で、本番の生成には使わない。
const network = { id: "network", name: "ネットワーク" };
const server = { id: "server", name: "サーバー" };
const dev = { id: "dev", name: "開発" };

const post = (id, date, title, category, content, extra = {}) => ({
  id, title, category, content,
  createdAt: `${date}T03:00:00.000Z`, updatedAt: `${date}T03:00:00.000Z`,
  publishedAt: `${date}T03:00:00.000Z`, revisedAt: `${date}T03:00:00.000Z`,
  ...extra,
});

const short = (text) => `<p>${text}</p><p>これは表示を確認するための見本記事です。</p>`;

export default [
  post("sample-elements", "2026-12-20", "【見本】リッチエディタで使える要素をひととおり並べて、長いタイトルの折り返しも確かめる", network, `
<p>microCMSのリッチエディタで書いた内容が、このブログでどう表示されるかを確認するための見本です。<strong>太字</strong>や<a href="https://dn42.dev/">外部リンク</a>、<code>wg show</code>のようなインラインコードも使えます。</p>
<h2 id="h-code">コードブロック</h2>
<p>ファイル名と言語を指定すると、色分けされて表示されます。</p>
<div data-filename="wg0.conf"><pre><code class="language-ini"># 見本の設定です
[Interface]
Address = fd00:db8::1/64
ListenPort = 51820

[Peer]
AllowedIPs = fd00:db8::/32
Endpoint = [2001:db8::1]:51820
</code></pre></div>
<pre><code class="language-javascript">// 長い行は横にスクロールします
const peers = await fetch("https://example.com/api/peers?state=established&amp;family=ipv6").then((res) =&gt; res.json());
for (const { asn, up } of peers) console.log(\`AS\${asn}: \${up ? "up" : "down"}\`, 100);
</code></pre>
<h2 id="h-text">文章まわり</h2>
<h3 id="h-list">リスト</h3>
<ul><li>箇条書きの項目</li><li>もうひとつの項目<ul><li>入れ子の項目</li></ul></li></ul>
<ol><li>順番のある手順</li><li>次の手順</li></ol>
<h3 id="h-quote">引用</h3>
<blockquote><p>引用した文章は、このように背景の色を変えて表示します。</p></blockquote>
<h2 id="h-table">表</h2>
<table><tbody><tr><th><p>役割</p></th><th><p>プロトコル</p></th><th><p>備考</p></th></tr><tr><td><p>内部経路</p></td><td><p>OSPFv3</p></td><td><p>WireGuardの上で動かす</p></td></tr><tr><td><p>経路交換</p></td><td><p>iBGP</p></td><td><p>ルートリフレクタを冗長化</p></td></tr></tbody></table>
<h2 id="h-image">画像</h2>
<p>画像を選ぶと原寸で開きます。</p>
<figure><img src="/images/network-diagram3.png" alt="ネットワーク構成図" width="940" height="591"><figcaption>図の説明文です。</figcaption></figure>
<h2 id="h-end">おわりに</h2>
<p>${"読み進めたときの行間や、目次の現在地の動きを確かめるための文章です。".repeat(8)}</p>
`, { revisedAt: "2026-12-24T03:00:00.000Z", eyecatch: { url: "/images/network-diagram3.png", width: 940, height: 591 } }),
  post("sample-2", "2026-11-28", "【見本】自宅サーバーの監視を見直す", server, short("メトリクスの集め方と、通知の減らし方についての記事が入る場所です。")),
  post("sample-3", "2026-10-15", "【見本】ルートリフレクタを冗長化する", network, short("経路の切り替わりを確かめる記事が入る場所です。"), { eyecatch: { url: "/images/network-diagram2.png", width: 1258, height: 603 } }),
  post("sample-4", "2026-08-30", "【見本】イベントでLTをしてきた", null, short("カテゴリを付けていない記事の見え方です。")),
  post("sample-5", "2026-06-07", "【見本】読み上げbotの遅延を測る", dev, short("計測の方法と結果についての記事が入る場所です。"), { description: "descriptionフィールドを用意すると、この文章が一覧と共有時の説明に使われます。" }),
  post("sample-6", "2025-12-31", "【見本】一年のふりかえり", dev, short("年が変わると、一覧の見出しも分かれます。")),
  post("sample-7", "2025-09-12", "【見本】はじめてのラックサーバー", server, short("古い記事の見え方です。"), { eyecatch: { url: "/images/bg.webp", width: 2560, height: 1920 } }),
];
