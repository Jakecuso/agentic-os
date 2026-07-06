// Ticker feed: Anthropic newsroom + Claude Code releases + status page.
// Each source fails independently; whatever succeeds gets merged.

async function fetchWithTimeout(url, opts = {}, ms = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
}

async function anthropicNews() {
  const res = await fetchWithTimeout('https://www.anthropic.com/news', {
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) AgenticOS/0.1' },
  });
  const html = await res.text();
  // Headlines appear as <h3>/<h2> text inside /news/... article cards
  const items = [];
  const SKIP = /^(terms|privacy|usage|products?|company|learn|explore|help|legal|follow|subscribe|news(room)?|featured|research)\b/i;
  const re = /<h[23][^>]*>([^<]{10,140})<\/h[23]>/g;
  let m;
  while ((m = re.exec(html)) && items.length < 6) {
    const text = decodeEntities(m[1]);
    if (SKIP.test(text)) continue;
    if (!items.some((i) => i.text === text)) {
      items.push({ source: 'ANTHROPIC', text, url: 'https://www.anthropic.com/news' });
    }
  }
  return items;
}

async function claudeCodeReleases() {
  const res = await fetchWithTimeout('https://github.com/anthropics/claude-code/releases.atom');
  const xml = await res.text();
  const items = [];
  const entryRe = /<entry>[\s\S]*?<title>([^<]+)<\/title>[\s\S]*?<link[^>]*href="([^"]+)"[\s\S]*?<\/entry>/g;
  let m;
  while ((m = entryRe.exec(xml)) && items.length < 4) {
    items.push({ source: 'CLAUDE CODE', text: `Release ${decodeEntities(m[1])}`, url: m[2] });
  }
  return items;
}

async function anthropicStatus() {
  const res = await fetchWithTimeout('https://status.anthropic.com/api/v2/summary.json');
  const data = await res.json();
  const items = [];
  for (const inc of data.incidents || []) {
    items.push({ source: 'STATUS', text: `⚠ ${inc.name} (${inc.status})`, url: 'https://status.anthropic.com' });
  }
  if (items.length === 0 && data.status) {
    items.push({ source: 'STATUS', text: `API status: ${data.status.description}`, url: 'https://status.anthropic.com' });
  }
  return items;
}

async function fetchNews() {
  const results = await Promise.allSettled([anthropicStatus(), claudeCodeReleases(), anthropicNews()]);
  const items = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  if (items.length === 0) {
    items.push({ source: 'AGENTIC OS', text: 'No news feed available — check network', url: '' });
  }
  return items;
}

module.exports = { fetchNews };
