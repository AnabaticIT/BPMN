import { chromium } from "@playwright/test";
const [port, ...files] = process.argv.slice(2);
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--no-sandbox"],
});
const p = await b.newPage({ viewport: { width: 1800, height: 1000 } });
for (const f of files) {
  await p.goto(`http://localhost:${port}/audit/view.html?f=${f}`);
  await p.waitForFunction(() => window.done, null, { timeout: 30000 });
  await p.screenshot({ path: `audit/out/${f}.png` });
}
await b.close();
