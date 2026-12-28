// README screenshots, failing if the app doesn't show what it should.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const [url, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(url);
await page.getByText(/^\d+ places?/).waitFor({ timeout: 120_000 });
await page.waitForTimeout(4000); // basemap tiles
await page.screenshot({ path: `${out}/search.png` });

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

const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await phone.goto(url);
await phone.getByText(/^\d+ places?/).waitFor({ timeout: 120_000 });
await phone.waitForTimeout(4000);
await phone.screenshot({ path: `${out}/phone.png` });

await browser.close();
if (errors.length) { console.error(errors); process.exit(1); }
console.log("ok");
