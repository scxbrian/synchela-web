import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { readDocs, page } from "../tools/gen-legal-pages.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("the public Privacy Policy and Terms pages say exactly what the app says", () => {
  const docs = readDocs(read("app/js/components/legal-sheet.js"));
  for (const key of ["privacy", "terms"]) {
    assert.equal(read(`${key}/index.html`), page(key, docs[key]), `${key}/index.html is stale: run node tools/gen-legal-pages.mjs`);
  }
  assert.match(docs.privacy.body, /Kenya Power tokens/);
});

test("search engines get the public pages and a sitemap, not the app or personal links", () => {
  const robots = read("robots.txt");
  for (const p of ["/app/", "/c/", "/i/", "/unsubscribe/"]) assert.match(robots, new RegExp(`Disallow: ${p}`));
  assert.match(robots, /Sitemap: https:\/\/synchela\.scxlabs\.co\.ke\/sitemap\.xml/);
  const map = read("sitemap.xml");
  for (const p of ["/", "/help/", "/privacy/", "/terms/"]) assert.ok(map.includes(`co.ke${p}</loc>`), p);
  const home = read("index.html");
  assert.match(home, /<link rel="canonical" href="https:\/\/synchela\.scxlabs\.co\.ke\/">/);
  assert.match(home, /"@type": "SoftwareApplication"/);
  assert.ok(!home.includes(".pdf"));
});
