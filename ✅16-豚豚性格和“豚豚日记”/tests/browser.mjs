import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp, readFile, mkdir, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const require = createRequire(import.meta.url);
const {chromium} = require("playwright");
const base = process.argv[2];
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+\/$/);
const tmp = await mkdtemp(join(tmpdir(), "saig16-"));
const results = new Map();
const errors = [];
const nativeCalls = [];
let failOnce = false;
let browser;

async function newPage(width, height, mobile = false) {
  const page = await browser.newPage({
    viewport: {width, height}, isMobile: mobile, hasTouch: mobile,
    deviceScaleFactor: 1, acceptDownloads: true, locale: "zh-CN", serviceWorkers: "block",
  });
  page.setDefaultTimeout(6500);
  page.on("pageerror", error => errors.push(error.message));
  page.on("requestfailed", req => {
    if (req.failure()?.errorText !== "net::ERR_ABORTED") {
      errors.push([new URL(req.url()).pathname, req.failure()?.errorText]);
    }
  });
  await page.route("**/*", route => {
    const req = route.request();
    if (!req.url().startsWith(base)) {
      errors.push("unexpected destination");
      return route.abort();
    }
    if (req.method() === "POST") {
      const data = req.postDataJSON();
      if (req.url() !== base + "api/diary" || Object.hasOwn(data, "mode")) {
        errors.push("unexpected API");
        return route.abort();
      }
      if (failOnce) {
        failOnce = false;
        return route.fulfill({status: 503, json: {error: "测试失败"}});
      }
    }
    return route.continue();
  });
  await page.goto(base);
  await page.click("#generate");
  await page.click("#confirm-cloud");
  await ready(page);
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() =>
    [...document.fonts].some(face => face.family.includes("AF Crayon Hand") && face.status === "loaded")));
  return page;
}

async function ready(page) {
  try {
    await page.locator("#download:enabled, #error:not([hidden])").first().waitFor();
  } catch (err) {
    console.error("Last local UI state", await page.evaluate(() => ({
      persona: document.querySelector(".persona-btn[aria-pressed=true]")?.dataset.persona,
      busy: document.querySelector(".paper").getAttribute("aria-busy"),
      entries: document.querySelectorAll(".entry").length,
      waiting: [...document.images].filter(i => !i.complete).map(i => i.getAttribute("src")),
      artwork: document.querySelector("#meadow").currentSrc,
      width: document.querySelector("#card").width,
      downloadable: !document.querySelector("#download").disabled
    })), errors);
    throw err;
  }
  if (await page.locator("#error").isVisible()) {
    throw new Error(JSON.stringify({
      issue: await page.locator("#error").innerText(),
      persona: await page.locator("#signature").innerText(),
      errors,
    }));
  }
  assert.equal(await page.locator(".entry").count(), 4);
  assert.equal(await page.locator("#card").getAttribute("width"), "1080");
  assert.equal(await page.locator("#generate").isVisible(), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.waitForFunction(() => [...document.images].every(image => image.complete && image.naturalWidth));
}

async function shot(page, name) {
  results.set("evidence/" + name + ".png", await page.screenshot({animations: "disabled"}));
}

async function chooseTheme(page, preference, tone) {
  await page.locator('saig-appearance input[value="' + preference + '"]').check();
  await page.locator('html[data-saig-tone="' + tone + '"][data-saig-preference="' + preference + '"]').waitFor();
}

async function checkLayout(page, selectors) {
  const problems = await page.evaluate(selectors => {
    const problems = [];
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth) problems.push("horizontal scroll");
    for (const el of document.querySelectorAll(selectors)) {
      if (!el.getClientRects().length) continue;
      const box = el.getBoundingClientRect();
      if (box.left < -1 || box.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1) {
        problems.push(el.id || el.className);
      }
    }
    return problems;
  }, selectors);
  assert.deepEqual(problems, []);
}

async function verifyGraphite(width) {
  const mobile = width === 320;
  const page = await newPage(width, mobile ? 720 : 850, mobile);
  const diary = page.locator(".entry-text");
  const card = () => page.locator("#card").evaluate(c => c.toDataURL());
  const layout = ".top, nav, nav a, #reset, saig-appearance, .persona-btn, #record-select, .event, .entry, #result, .actions, #share-note, #error";
  const theme = page.locator("html");
  assert.equal(await theme.getAttribute("data-saig-preference"), "system");
  await page.emulateMedia({colorScheme: "dark"});
  await page.locator('html[data-saig-tone="dark"]').waitFor();
  await checkLayout(page, layout);
  await page.focus('[data-persona="bright"]');
  await page.keyboard.press("ArrowRight");
  await ready(page);
  assert.ok(await page.locator('[data-persona="gentle"]').evaluate(el =>
    el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none"));
  await page.selectOption("#record-select", "pending");
  await ready(page);
  await page.locator(".round-link").last().press("Enter");
  assert.deepEqual(await page.locator(".originals:visible b").allTextContents(), ["米粒", "青豆"]);
  assert.match(await page.locator(".originals:visible").innerText(), /4 分可以吗/);
  await chooseTheme(page, "light", "light");
  assert.equal(await page.locator(".originals:visible").count(), 1);
  await checkLayout(page, layout);
  await page.click("#edit");
  // Simulate a PNG encoder callback that never arrives once.
  if (mobile) await page.locator("#card").evaluate(canvas => {
    canvas.toBlob = () => { delete canvas.toBlob; };
  });
  await page.locator(".change-btn").last().click();
  await ready(page);
  if (mobile) await download(page);
  const texts = await diary.allTextContents();
  const before = await card();
  await chooseTheme(page, "dark", "dark");
  assert.equal(await page.locator("#record-select").inputValue(), "pending");
  assert.equal(await page.locator("#edit").getAttribute("aria-pressed"), "true");
  assert.deepEqual(await diary.allTextContents(), texts);
  assert.ok(await card() === before, "page color must not change PNG colors");
  await checkLayout(page, layout);
  await page.click("#edit");
  await page.click("#compare");
  await page.locator("#compare-dialog[open]").waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await page.locator("#compare").evaluate(el => el === document.activeElement));
  // The final, fast selection must win even if earlier SVGs or canvases are still loading.
  await page.evaluate(() => {
    for (const id of ["precise", "gentle", "bright", "gentle", "precise"]) {
      document.querySelector('[data-persona="' + id + '"]').click();
    }
  });
  await ready(page);
  assert.match(await page.locator("#signature").innerText(), /严谨/);
  assert.match(await page.locator("#card").getAttribute("aria-label"), /严谨/);
  await page.reload();
  await page.click("#generate");
  await page.click("#confirm-cloud");
  await ready(page);
  assert.equal(await theme.getAttribute("data-saig-preference"), "dark");
  await page.emulateMedia({colorScheme: "light"});
  assert.equal(await theme.getAttribute("data-saig-tone"), "dark");
  await chooseTheme(page, "system", "light");
  await page.emulateMedia({colorScheme: "dark"});
  await page.locator('html[data-saig-tone="dark"]').waitFor();
  failOnce = true;
  await page.selectOption("#record-select", "umbrella");
  await page.locator("#error").waitFor();
  await checkLayout(page, layout);
  assert.ok(await page.locator("#download").isDisabled());
  await page.locator("#retry").press("Enter");
  await ready(page);
  await page.click("#source");
  await page.locator(".round-link").first().click();
  assert.match(await page.locator(".originals:visible").innerText(), /16:00/);
  await checkLayout(page, layout);
  await page.click("#preview");
  await checkLayout(page, "#image-dialog, #card, #image-note");
  await download(page, "#save-card");
  await page.keyboard.press("Escape");
  await page.goto(base + "guide");
  await page.evaluate(() => document.fonts.ready);
  await checkLayout(page, "main, table, td, th, h1, h2");
  await page.emulateMedia({media: "print", colorScheme: "dark"});
  const printStyle = () => page.evaluate(() => ["body","main","h2","th"].map(s => {
    const style = getComputedStyle(document.querySelector(s));
    return [style.color, style.backgroundColor, style.fontFamily];
  }));
  const darkPrint = await printStyle();
  await page.emulateMedia({media: "print", colorScheme: "light"});
  await page.locator('html[data-saig-tone="light"]').waitFor();
  assert.deepEqual(await printStyle(), darkPrint);
  await page.close();
  console.log("PASS Graphite", width, "px: keyboard, originals, theme persistence, edits, retry, PNG and print.");
}

async function download(page, selector = "#download") {
  const [file] = await Promise.all([page.waitForEvent("download"), page.locator(selector).click()]);
  const png = await readFile(await file.path());
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 1080);
  assert.ok(png.readUInt32BE(20) > 900);
  const preview = await page.locator("#card").evaluate(c => c.toDataURL().split(",")[1]);
  assert.ok(png.equals(Buffer.from(preview, "base64")), "preview/download differ");
  return png;
}

async function desktop() {
  const page = await newPage(1366, 850);
  const status = () => page.locator("#result-status").innerText();
  const card = () => page.locator("#card").getAttribute("aria-label");
  const entries = () => page.locator(".entry-text").allTextContents();
  const choose = async record => {
    await page.selectOption("#record-select", record);
    await ready(page);
  };
  assert.equal(await status(), "已约定");
  await shot(page, "01-desktop-bright");
  const original = [];
  const texts = [];
  for (const [id, persona] of [["01", "bright"], ["02", "gentle"], ["03", "precise"]]) {
    await page.click("[data-persona=" + persona + "]");
    await ready(page);
    texts.push(await entries());
    assert.match(await card(), /AI 生成文案 · 云端编排/);
    assert.doesNotMatch(await card(), /米粒|青豆/);
    assert.match(await card(), /还没交换/);
    await page.click("#source");
    original.push(await page.locator(".bubble").allTextContents());
    await page.click("#source");
    if (persona === "gentle") {
      await page.click("#compare");
      await page.locator("#compare-dialog[open]").waitFor();
      assert.equal(await page.locator(".version").count(), 3);
      await shot(page, "02-gentle");
      await page.keyboard.press("Escape");
    }
    results.set("samples/" + id + "-" + persona + ".png", await download(page));
  }
  assert.equal(new Set(original.map(r => r.join(""))).size, 1);
  for (let i = 0; i < 4; i++) assert.equal(new Set(texts.map(r => r[i])).size, 3);
  await page.reload();
  await page.click("#generate");
  await page.click("#confirm-cloud");
  await ready(page);
  assert.equal(await page.locator('[data-persona="precise"]').getAttribute("aria-pressed"), "true");
  await choose("pending");
  await page.click("#source");
  await chooseTheme(page, "dark", "dark");
  await page.locator(".round-link").last().click();
  assert.equal(await status(), "待回复");
  assert.match(await card(), /尚未回复/);
  assert.equal(await page.locator(".event").count(), 2);
  await shot(page, "03-pending");
  await download(page);
  await chooseTheme(page, "system", "light");
  await choose("declined");
  assert.equal(await page.locator("#share-note").innerText(), "");
  assert.equal(await status(), "未约定");
  assert.match(await card(), /拒绝/);
  await page.click("#edit");
  const old = await entries();
  for (const button of await page.locator(".change-btn").all()) await button.click();
  await ready(page);
  const edited = await entries();
  assert.ok(edited.every((entry,i) => entry !== old[i]));
  assert.match(await card(), /拒绝/);
  await shot(page, "04-edit");
  await page.click("#edit");
  await page.click("[data-persona=bright]");
  await ready(page);
  await choose("pending");
  await page.click("[data-persona=precise]");
  await ready(page);
  await choose("declined");
  assert.deepEqual(await entries(), edited);
  await page.locator("#privacy").uncheck();
  await ready(page);
  assert.match(await card(), /米粒.*青豆/);
  const named = await download(page);
  await page.locator("#privacy").check();
  await ready(page);
  assert.doesNotMatch(await card(), /米粒|青豆/);
  assert.notDeepEqual(await download(page), named);
  failOnce = true;
  await page.selectOption("#record-select", "umbrella");
  await page.locator("#error").waitFor();
  assert.ok(await page.locator("#download").isDisabled());
  assert.match(await page.locator("#entries").innerText(), /点击生成日记/);
  assert.equal(await card(), null);
  await page.click("#retry");
  await ready(page);
  const checkMeeting = async () => {
    assert.equal(await page.locator("#privacy").isChecked(), true);
    assert.match(await card(), /借.*尚未取伞/);
    assert.doesNotMatch(await card(), /贴纸|积分|米粒|青豆|图书馆|门口|\d+:\d+/);
    assert.match((await entries()).join(" "), /16:00.*16:30/);
  };
  await checkMeeting();
  await page.click("#preview");
  await shot(page, "06-private-meeting");
  const anonymous = await download(page, "#save-card");
  await page.keyboard.press("Escape");
  for (const persona of ["precise", "gentle", "bright"]) {
    await page.click("[data-persona=" + persona + "]");
    await ready(page);
    await checkMeeting();
    await page.click("#edit");
    for (const button of await page.locator(".change-btn").all()) await button.click();
    await ready(page);
    await page.click("#edit");
    await checkMeeting();
    await page.locator("#privacy").uncheck();
    await ready(page);
    assert.match(await card(), /米粒.*16:00.*图书馆门口.*16:30.*尚未取伞/);
    assert.notDeepEqual(await download(page), anonymous);
  }
  await choose("declined");
  assert.equal(await page.locator("#privacy").isChecked(), true);
  assert.doesNotMatch(await card(), /米粒|青豆|图书馆/);
  await page.click("#reset");
  await page.click("#generate");
  await page.click("#confirm-cloud");
  await ready(page);
  assert.equal(await status(), "已约定");
  assert.deepEqual(await entries(), texts[0]);
  assert.equal(await page.locator("#privacy").isChecked(), true);
  const guideOpen = page.waitForEvent("popup");
  await page.click('a[href="/guide"]');
  const guide = await guideOpen;
  await guide.waitForLoadState("load");
  assert.equal(await guide.locator("tbody tr").count(), 4);
  assert.equal(await guide.locator("img").evaluate(img => !!img.naturalWidth), true);
  const pdf = await guide.pdf({preferCSSPageSize:true, printBackground:true});
  assert.equal((pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length, 1, "guide must print as one page");
  await guide.close();
  await page.close();
  console.log("PASS desktop: 3 voices, originals, edits, reload, pending, refusal, anonymization, retry, reset, 1 print page.");
}

async function mobile() {
  const page = await newPage(390, 844, true);
  const box = await page.locator("#download").boundingBox();
  assert.ok(box.y + box.height <= 844);
  console.log("Mobile first screen", Math.round((await page.locator("#entries").boundingBox()).y), Math.round(box.y));
  await page.tap("#source");
  await page.locator("#dialogue").waitFor();
  assert.match(await page.locator("#dialogue").innerText(), /我用 3 分/);
  await page.tap("#mobile-play");
  assert.match(await page.locator("#dialogue").innerText(), /嘿！/);
  await page.tap("#source");
  await page.tap("[data-persona=gentle]");
  await ready(page);
  await page.tap("#preview");
  await page.locator("#image-dialog[open]").waitFor();
  await shot(page, "05-mobile-share");
  const mobilePng = await download(page, "#save-card");
  assert.equal(mobilePng.readUInt32BE(16),1080);
  await page.tap("#image-dialog .close");
  // Simulate the optional native API locally. Never invoke an OS share sheet.
  await page.exposeFunction("recordShare", file => nativeCalls.push(file));
  await page.evaluate(() => {
    Object.defineProperty(navigator, "canShare", {value: () => true, configurable:true});
    Object.defineProperty(navigator, "share", {value: async ({files}) => {
      await window.recordShare([files[0].name, files[0].type]);
      throw new DOMException("cancel", "AbortError");
    }, configurable:true});
  });
  await page.tap("[data-persona=precise]");
  await ready(page);
  await page.tap("#preview");
  await page.tap("#native-share");
  await page.getByText(/已取消分享/).waitFor();
  assert.deepEqual(nativeCalls, [["豚豚日记-precise-agreed.png", "image/png"]]);
  await page.tap("#image-dialog .close");
  for (const width of [320,360,430,768,861,1024]) {
    await page.setViewportSize({width,height:844});
    await page.selectOption("#record-select", "umbrella");
    await ready(page);
    await page.click("#compare");
    await page.locator("#compare-dialog[open]").waitFor();
    assert.ok(await page.locator("#compare-dialog").evaluate(d => d.scrollWidth <= d.clientWidth + 1));
    await page.click("#compare-dialog .close");
  }
  await page.close();
  console.log("PASS mobile: touch, PNG download, simulated file sharing and cancellation, seven responsive widths.");
}

try {
  browser = await chromium.launch({
    channel: "chrome", headless: true, downloadsPath: tmp,
    args: ["--disable-background-networking", "--disable-sync", "--no-proxy-server",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]
  });
  await desktop();
  await mobile();
  await verifyGraphite(1366);
  await verifyGraphite(320);
  assert.deepEqual(errors, []);
  assert.equal(results.size, 9);
  for (const dir of ["samples", "evidence"]) await mkdir(dir, {recursive:true});
  for (const [file, bytes] of results) await writeFile(file, bytes);
  console.log("PASS: 6 Chrome screenshots, 3 downloaded diary samples.");
} finally {
  await browser?.close();
  await rm(tmp, {recursive:true, force:true});
}
