// Explicit offline browser verification: no application server or provider.
import { chromium } from "@playwright/test";
import { calculate, sampleInput, type OnePagerInput } from "../../lib/finance-kernels/company-onepager";
import { writeFileSync } from "node:fs";
async function verify() {
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
  await page.route("**/*", route => route.abort());
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  for (const [name, input] of [["sample", sampleInput], ["user", { ...sampleInput, company: { name: "User Supplied Entity", ticker: "USER" }, valuation: [] }]] as [string, OnePagerInput][]) {
    await page.setContent(calculate(input).html);
    const bounds = await page.locator("article").boundingBox();
    if (!bounds || bounds.height > 1122) throw Error(`${name} exceeds one A4 page: ${bounds?.height}`);
    if (await page.locator("script,img,a,object,embed").count()) throw Error("Unsafe active content");
    writeFileSync(`/tmp/f2-${name}.html`, calculate(input).html);
    await page.screenshot({ path: `/tmp/f2-${name}.png`, fullPage: true });
    console.log(name, bounds, "sections", await page.locator("h2").allTextContents());
  }
  if (errors.length) throw Error(errors.join("\n"));
} finally { await browser.close(); }

}
verify().catch(e => { console.error(e); process.exitCode = 1; });
