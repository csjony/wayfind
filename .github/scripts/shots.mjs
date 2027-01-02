// README screenshots, failing if the app doesn't show what it should or has an accessibility fault.
import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [url, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ args });
// A profile on disk, as people have: a private window's cache is too small for the database.
const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "visitor-")), { args, viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sound = async (p, where) => {
  const { violations } = await new AxeBuilder({ page: p }).exclude(".maplibregl-map").analyze();
  errors.push(...violations.map((v) => `${where}: ${v.id} ${v.nodes[0].target}`));
  if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) errors.push(`${where}: scrolls sideways`);
};
// Whether the street map itself is on the page, and not the sketch that stands in for it.
const mapped = (p) => p.evaluate(() => !document.querySelector(".nomap-note") && !!document.querySelector(".maplibregl-canvas"));
await page.goto(url);
await page.getByText(/^\d+ places?/).waitFor({ timeout: 120_000 });
await page.waitForTimeout(4000); // basemap tiles
await page.screenshot({ path: `${out}/search.png` });
await sound(page, "search");
const firstVisit = await mapped(page);

await page.getByRole("button", { name: "Cafés" }).click();
await page.getByRole("button", { name: "Pharmacies" }).click();
await page.getByLabel("Open at").selectOption("sun13");
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/cafes-sunday.png` });

await page.getByRole("radio", { name: "Density" }).click();
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/density.png` });
await page.getByRole("radio", { name: "Clusters" }).click();
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/clusters.png` });
await page.getByRole("radio", { name: "Places" }).click();

await page.getByRole("tab", { name: "Lists" }).click();
await page.getByRole("button", { name: "sam" }).click();
await page.getByText("Step-free places for Mum").click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/lists.png` });
await sound(page, "lists");
// Sam takes a place off their own list, and can't off someone else's.
const places = page.locator(".lists .results li");
const before = await places.count();
await places.first().getByRole("button", { name: /^Remove/ }).click();
await page.waitForFunction((n) => document.querySelectorAll(".lists .results li").length === n, before - 1);
await page.getByRole("button", { name: /Late-night pharmacies/ }).click();
await page.waitForTimeout(500);
if (await page.getByRole("button", { name: /^Remove/ }).count()) errors.push("a Remove button on Alex's list");

await page.getByRole("tab", { name: /Search/ }).click();
const save = page.getByLabel(/^Save /).first();
await save.selectOption({ label: "Late-night pharmacies (alex's)" });
await page.getByText(/The database refused/).waitFor();
await page.getByRole("tab", { name: /Queries/ }).click();
// The newest query is the refused save, so open the radius search to show its index plan.
const nearby = page.locator("details", { has: page.locator("pre.plan", { hasText: "places_geog_idx" }) }).first();
await nearby.locator("summary").click();
await nearby.locator("pre.plan").waitFor();
await nearby.scrollIntoViewIfNeeded();
await page.screenshot({ path: `${out}/queries.png` });

await sound(page, "queries");

// Coming back: the map is there again, and the database comes from the browser's own copy.
await page.close();
const again = await context.newPage();
again.on("pageerror", (e) => errors.push(`return visit: ${e.message}`));
await again.goto(url);
await again.getByText(/^\d+ places?/).waitFor({ timeout: 60_000 });
await again.waitForTimeout(3000);
if (firstVisit && !(await mapped(again))) errors.push("return visit: the street map is gone");
await again.getByLabel("Open at").selectOption("night");
await again.getByText(/is running in your browser/).waitFor({ timeout: 60_000 });
await again.getByText(/open 2:00 at night/).waitFor();
const sent = await again.evaluate(() => performance.getEntriesByType("resource").filter((r) => r.name.startsWith(location.origin)).reduce((n, r) => n + r.transferSize, 0));
console.log(`street map: first visit ${firstVisit}, return visit ${await mapped(again)}; sent over the network this time: ${Math.round(sent / 1000)} kB`);
if (sent > 2_000_000) errors.push("return visit: downloaded the database again");

const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
await phone.goto(url);
await phone.getByText(/^\d+ places?/).waitFor({ timeout: 120_000 });
await phone.waitForTimeout(4000);
await phone.screenshot({ path: `${out}/phone.png` });
await sound(phone, "phone");

await context.close();
await browser.close();
if (errors.length) { console.error(errors); process.exit(1); }
console.log("ok");
