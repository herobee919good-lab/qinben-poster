// Locate the official Xiaohongshu Android package advertised on its download page.
const pageUrl = 'https://www.xiaohongshu.com/download';
const page = await (await fetch(pageUrl, { redirect: 'follow' })).text();
const scripts = [...page.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
const strings = new Set();
for (const text of [page]) {
  for (const match of text.replace(/\\u002F/g, '/').matchAll(/https?:\/\/[^"'<>\\ ]+/g)) {
    const url = match[0].replace(/[),;]+$/, '');
    if (/apk|xhscdn|download|android/i.test(url)) strings.add(url);
  }
}
for (const src of scripts) {
  try {
    const script = await (await fetch(src)).text();
    for (const match of script.replace(/\\u002F/g, '/').matchAll(/https?:\/\/[^"'<>\\ ]+/g)) {
      const url = match[0].replace(/[),;]+$/, '');
      if (/\.apk|android|download.*xhs|xhs.*download/i.test(url)) strings.add(url);
    }
    for (const match of script.matchAll(/[A-Za-z0-9:_\/.-]{0,80}\.apk/g)) {
      strings.add(match[0]);
    }
  } catch (error) {
    console.error('script failed', src, error.message);
  }
}
for (const s of [...strings].sort()) console.log(s);
