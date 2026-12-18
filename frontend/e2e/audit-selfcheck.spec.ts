import { test, expect } from "@playwright/test";
import { audit, start } from "./helpers";
test("audit catches planted problems", async ({ page }) => {
  await start(page, "de", "/projects");
  await page.evaluate(() => {
    const d = document.createElement("div");
    d.style.cssText = "position:fixed;top:300px;left:300px;width:80px;border:1px solid red;background:#fff;white-space:nowrap";
    d.textContent = "Dieser Text ist viel zu lang für die Box";
    document.body.appendChild(d);
    const b = document.createElement("button");
    b.textContent = "Verdeckt"; b.style.cssText = "position:fixed;top:500px;left:300px";
    const c = document.createElement("div"); c.style.cssText = "position:fixed;top:490px;left:290px;width:200px;height:60px;background:#eee";
    document.body.append(b, c);
  });
  const p = await audit(page, "de");
  console.log(p);
  expect(p.some((x) => x.includes("outside its box"))).toBe(true);
  expect(p.some((x) => x.includes("control covered"))).toBe(true);
});
