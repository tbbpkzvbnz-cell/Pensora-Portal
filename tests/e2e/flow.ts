import { PDFDocument } from "pdf-lib";
/**
 * End-to-end smoke test of the main business flow with fictitious data.
 * Requires: dev server (SMS_PROVIDER=dev-log, log written to $DEV_LOG), seeded demo users, Chrome.
 *   BASE=http://localhost:3100 DEV_LOG=/tmp/dev.log npx tsx tests/e2e/flow.ts
 */
import { readFileSync } from "node:fs";
import { chromium, type Page, type Browser } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:3100";
const LOG = process.env.DEV_LOG ?? "/tmp/dev.log";
const PW = process.env.DEMO_PASSWORD ?? "Demo-Passwort-2026!";
const SHOTS = process.env.SHOTS ?? "/tmp/shots";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";

let failures = 0;
function check(cond: unknown, msg: string) {
  console.log(`${cond ? "✓" : "✗"} ${msg}`);
  if (!cond) failures++;
}

function lastCode(phone: string): string {
  const lines = readFileSync(LOG, "utf8").split("\n").filter((l) => l.includes(`an ${phone}`) && l.includes("Anmeldecode"));
  const m = /Anmeldecode: (\d{6})/.exec(lines.at(-1) ?? "");
  if (!m) throw new Error("Kein OTP im Log für " + phone);
  return m[1];
}

/** Whether the last login per e-mail needed the SMS code step. */
const usedSmsCode = new Map<string, boolean>();

async function login(browser: Browser, email: string, phone: string) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "de-CH" });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name="identifier"]', email);
  await page.fill('input[name="password"]', PW);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/(login\/code|dashboard)$/);
  usedSmsCode.set(email, page.url().endsWith("/login/code"));
  if (page.url().endsWith("/dashboard")) return page; // Pensora GL / Backoffice: no SMS code
  await page.waitForTimeout(300);
  await page.fill('input[name="code"]', lastCode(phone));
  await page.click('button[type="submit"]:has-text("Anmelden")');
  await page.waitForURL("**/dashboard");
  return page;
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function confirmDialog(page: Page, buttonText: string, confirmText: string) {
  await page.click(`button:has-text("${buttonText}")`);
  await page.click(`dialog[open] button[type="submit"]:has-text("${confirmText}")`);
}

let responseHref = "";
async function main() {
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
  const suffix = Date.now().toString().slice(-5);

  // 1) Wrong password is rejected
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(`${BASE}/login`);
    await p.fill('input[name="identifier"]', "bruno@alpha.example.ch");
    await p.fill('input[name="password"]', "falsch-falsch-falsch");
    await p.click('button[type="submit"]');
    await p.waitForSelector('form [role="alert"]');
    check((await p.textContent('form [role="alert"]'))?.includes("falsch"), "Falsches Passwort wird abgelehnt");
    await ctx.close();
  }

  // 2) Advisor creates customer and starts application
  const adv = await login(browser, "bruno@alpha.example.ch", "+41790000006");
  check(adv.url().endsWith("/dashboard") && usedSmsCode.get("bruno@alpha.example.ch") === true, "Berater: Login mit SMS-Code");
  await shot(adv, "01-dashboard-berater");
  check(!(await adv.isVisible('nav >> text="Überprüfungen & Übermittlungen"')), "Berater sieht Prüfung nicht im Menü");
  await adv.goto(`${BASE}/kunden/neu`);
  await adv.fill('input[name="firstName"]', "Testa");
  await adv.fill('input[name="lastName"]', `Fiktiv${suffix}`);
  await adv.fill('input[name="birthDate"]', "1970-05-17");
  await adv.fill('input[name="ahvNumber"]', "756.1234.5678.98");
  await adv.fill('input[name="street"]', "Testweg 1");
  await adv.fill('input[name="postalCode"]', "8000");
  await adv.fill('input[name="city"]', "Musterstadt");
  await adv.fill('input[name="phone"]', `079 555 ${suffix.slice(0, 2)} ${suffix.slice(2, 4)}`);
  await adv.fill('input[name="email"]', `testa${suffix}@example.ch`);
  await adv.click('button:has-text("Kunde erfassen")');
  await adv.waitForTimeout(800);
  check(await adv.isVisible("text=Ungültige AHV-Nummer"), "Ungültige AHV-Prüfziffer wird erkannt");
  // compute valid AHV with a random middle part
  const digits = "756" + suffix + "1234";
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  const ahv = digits + ((10 - (sum % 10)) % 10);
  await adv.fill('input[name="ahvNumber"]', ahv);
  await adv.click('button:has-text("Kunde erfassen")');
  await adv.waitForURL(/\/kunden\/[0-9a-f-]{36}\?neu=1/);
  const customerUrl = adv.url().split("?")[0];
  const customerId = customerUrl.split("/").pop()!;
  check(await adv.isVisible("text=Neu erfasst"), "Kunde erfasst mit Status „Neu erfasst“");
  await shot(adv, "02-kundenakte");
  await confirmDialog(adv, "Freizügigkeitsanfrage auslösen", "Antrag starten");
  await adv.waitForURL(/\/antraege\/[0-9a-f-]{36}$/);
  const appUrl = adv.url();
  const appId = appUrl.split("/").pop()!;
  check(true, "Freizügigkeitsanfrage gestartet");
  const preview = await adv.request.get(`${BASE}/api/antraege/${appId}/vorschau`);
  check(preview.ok() && (await preview.body()).subarray(0, 5).toString() === "%PDF-", "PDF-Vorschau aus Originalformular wird erzeugt");
  await adv.click('button:has-text("Link per SMS senden")');
  await adv.waitForSelector("text=Erfassungslink per SMS gesendet");
  const link = (await adv.textContent("div.font-mono"))!.trim();
  check(link.includes("/erfassung/"), "Erfassungslink erstellt und per SMS (Dev-Log) gesendet");
  await shot(adv, "03-antrag-entwurf");
  await adv.goto(`${BASE}/kunden?status=link_versendet`);
  check(await adv.isVisible(`a[href="/kunden/${customerId}"]`), "Kundenstatus „Link versendet“ gesetzt, Filter greift");

  // 3) Customer captures ID + signature on mobile
  const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "de-CH" });
  const cp = await mob.newPage();
  await cp.goto(link.replace(/^https?:\/\/[^/]+/, BASE));
  await shot(cp, "04-erfassung-start");
  await cp.setInputFiles('input[type="file"][capture]', `${SHOTS}/id_front.jpg`);
  await cp.waitForSelector('img[alt="ID – Vorderseite"]');
  await cp.click('button:has-text("Weiter")');
  await cp.setInputFiles('input[type="file"]:not([capture])', `${SHOTS}/id_back.jpg`);
  await cp.waitForSelector('img[alt="ID – Rückseite"]');
  await cp.click('button:has-text("Weiter")');
  const box = (await cp.locator("canvas").boundingBox())!;
  await cp.mouse.move(box.x + 30, box.y + 120);
  await cp.mouse.down();
  for (let i = 0; i <= 30; i++) await cp.mouse.move(box.x + 30 + i * 9, box.y + 120 - Math.sin(i / 3) * 40);
  await cp.mouse.up();
  await cp.click('button:has-text("Übernehmen")');
  await cp.waitForSelector('img[alt="Unterschrift"]');
  await shot(cp, "05-erfassung-unterschrift");
  await cp.click('button:has-text("Weiter")');
  await cp.check('input[type="checkbox"]');
  await cp.click('button:has-text("Unterlagen absenden")');
  await cp.waitForSelector("text=Vielen Dank");
  check(true, "Kunde hat ID und Unterschrift mobil übermittelt");
  await shot(cp, "06-erfassung-fertig");
  await cp.goto(link.replace(/^https?:\/\/[^/]+/, BASE));
  check(await cp.isVisible("text=Bereits erfasst"), "Link ist danach nicht mehr verwendbar");
  await mob.close();

  await adv.goto(appUrl);
  check(await adv.isVisible("text=Neu eingegangen"), "Antrag automatisch an Pensora übergeben");
  check(!(await adv.isVisible("text=Vollständiges PDF herunterladen")), "Berater: unterschriebenes PDF (mit Ausweis/Unterschrift) nicht herunterladbar");
  const advPreview = await adv.request.get(`${BASE}/api/antraege/${appId}/vorschau`);
  check(advPreview.ok(), "Berater: Vorschau ohne Unterschrift weiterhin verfügbar");
  await adv.goto(`${customerUrl}?tab=dokumente`);
  check((await adv.locator("text=Vorhanden · nur Pensora").count()) >= 3 && !(await adv.isVisible('td a:has-text("Öffnen")')), "Berater: Ausweis und Unterschrift in Dokumente gesperrt");

  // 4) Access control: another broker's advisor cannot see this customer
  const other = await login(browser, "berta@beta.example.ch", "+41790000009");
  const r1 = await other.goto(customerUrl);
  check(r1?.status() === 404, "Fremder Berater: Kundenakte per URL → 404");
  const r2 = await other.request.get(`${BASE}/api/antraege/${appId}/vorschau`);
  check(r2.status() === 404, "Fremder Berater: Antrags-PDF per API → 404");
  const r3 = await other.goto(`${BASE}/pruefung`);
  check(r3?.url().includes("/kein-zugriff"), "Berater: /pruefung gesperrt");
  const r4 = await other.request.get(`${BASE}/api/export/kunden`);
  check(r4.status() === 403, "Berater: Export gesperrt");
  const bgl = await login(browser, "gl@alpha.example.ch", "+41790000005");
  check(usedSmsCode.get("gl@alpha.example.ch") === true, "Broker GL: Login mit SMS-Code");
  check((await bgl.goto(customerUrl))?.status() === 200, "Broker GL derselben Firma sieht Kunden");
  const bgl2 = await login(browser, "gl@beta.example.ch", "+41790000008");
  check((await bgl2.goto(customerUrl))?.status() === 404, "Broker GL anderer Firma sieht Kunden nicht");

  // 5) Back office reviews
  const bo = await login(browser, "backoffice@demo.example.ch", "+41790000002");
  check(bo.url().endsWith("/dashboard") && usedSmsCode.get("backoffice@demo.example.ch") === false, "Pensora Backoffice: Login ohne SMS-Code");
  await bo.goto(`${BASE}/pruefung`);
  await shot(bo, "07-pruefung-eingang");
  await bo.click(`a:has-text("Fiktiv${suffix}")`);
  await bo.waitForURL(/\/pruefung\/[0-9a-f-]{36}$/);
  // Regression: back office must always see ID copies, signature and the full form with attachments
  {
    await bo.waitForLoadState("networkidle");
    const srcs = await bo.$$eval('img[src^="/api/dokumente/"]', (els) => els.map((e) => e.getAttribute("src")!));
    const imgs = await Promise.all(srcs.map(async (src) => { const r = await bo.request.get(BASE + src); return [src, r.status() === 200 && (r.headers()["content-type"] ?? "").startsWith("image/")] as const; }));
    const fullHref = await bo.getAttribute('a:has-text("Vollständiges PDF herunterladen")', "href");
    const full = fullHref ? await bo.request.get(BASE + fullHref) : null;
    const fullPdf = full?.status() === 200 ? await full.body() : null;
    const pages = fullPdf ? (await PDFDocument.load(fullPdf)).getPageCount() : 0;
    check(imgs.length === 3 && imgs.every((i) => i[1]), "Backoffice: Ausweis vorne/hinten und Unterschrift sichtbar");
    check(fullPdf !== null && pages >= 2, "Backoffice: vollständige Vollmacht mit Beilagen herunterladbar");
    await bo.goto(customerUrl);
    check(await bo.isVisible("text=Vollmacht inkl. ID und Unterschrift (PDF)"), "Backoffice: Vollmacht mit Beilagen auch in der Kundenakte");
    await bo.goBack();
  }
  await bo.selectOption('select[name="status"]', "rueckfrage_erforderlich");
  await bo.click('button:has-text("Status speichern")');
  await bo.waitForSelector("text=Bitte eine interne Notiz");
  check(true, "Rückfrage ohne Notiz wird abgelehnt");
  await bo.selectOption('select[name="status"]', "bereit_zur_uebermittlung");
  await bo.fill('textarea[name="note"]', "");
  await bo.click('button:has-text("Status speichern")');
  await bo.waitForSelector("text=Status gespeichert");
  await bo.reload();
  check(await bo.isVisible("text=Bereit zur Übermittlung"), "Backoffice: Status Bereit zur Übermittlung");
  await shot(bo, "08-pruefung-detail");
  const emailActive = !(await bo.isVisible("text=E-Mail-Integration nicht aktiv"));
  if (emailActive) {
    await bo.click('button:has-text("E-Mail senden")');
    await bo.waitForSelector("text=Versandprotokoll", { timeout: 20000 });
    check(await bo.isVisible("text=Versendet") && (await bo.isVisible("text=Warten auf Antwort")), "Übermittlung an Zentralstelle versendet, protokolliert, Status „Warten auf Antwort“");
    check(await bo.isVisible("text=Ausgang an Zentralstelle"), "Backoffice sieht Ausgangsdatum und Uhrzeit");
    // advisor must not see when Pensora transmitted
    await adv.goto(appUrl);
    check(!(await adv.isVisible("text=Übermittlung an Zentralstelle")), "Berater sieht kein Übermittlungsdatum im Antrag");
    await adv.goto(`${BASE}/antraege`);
    check(!(await adv.isVisible('th:has-text("An Zentralstelle")')), "Berater sieht keine Spalte „An Zentralstelle“");
    await bgl.goto(customerUrl);
    check(!(await bgl.isVisible('th:has-text("An Zentralstelle")')) && !(await bgl.isVisible("text=An Zentralstelle übermittelt")), "Broker GL sieht kein Übermittlungsdatum");
    // back office: response received
    await bo.goto(appUrl.replace("/antraege/", "/pruefung/"));
    await confirmDialog(bo, "Rückmeldung erhalten", "Status setzen");
    await bo.waitForTimeout(800);
    await bo.reload();
    check(await bo.isVisible('span:has-text("Rückmeldung erhalten")'), "Backoffice setzt „Rückmeldung erhalten“");
    // back office uploads the scanned answer; Pensora roles can open it, advisors cannot
    const letter = await (await bo.request.get(`${BASE}/api/antraege/${appId}/vorschau`)).body();
    await bo.setInputFiles('input[name="file"]', { name: "antwort.pdf", mimeType: "application/pdf", buffer: letter });
    await bo.fill('input[name="ahvLast4"]', ahv.slice(-4));
    await bo.check('input[name="confirmed"]');
    await bo.click('button:has-text("Antwortdokument speichern")');
    await bo.waitForTimeout(1000);
    await bo.reload();
    const respHref = await bo.getAttribute('a:has-text("Ansehen")', "href");
    const boResp = respHref ? await bo.request.get(BASE + respHref) : null;
    check(boResp?.status() === 200 && (await boResp.body()).subarray(0, 4).toString() === "%PDF", "Backoffice: Antwort der Zentralstelle einsehbar");
    const advResp = respHref ? await adv.request.get(BASE + respHref) : null;
    check(advResp?.status() === 404, "Berater: Antwort der Zentralstelle nicht einsehbar");
    responseHref = respHref ?? "";
  } else {
    check(await bo.isDisabled('button:has-text("E-Mail senden")'), "Ohne E-Mail-Integration ist der Versand deaktiviert");
  }
  check((await bo.goto(`${BASE}/mitarbeiter`))?.url().includes("/kein-zugriff"), "Backoffice: Mitarbeiterverwaltung gesperrt");

  // 6) GL: outcome + portfolio
  const gl = await login(browser, "gl@demo.example.ch", "+41790000001");
  check(gl.url().endsWith("/dashboard") && usedSmsCode.get("gl@demo.example.ch") === false, "Pensora GL: Login ohne SMS-Code");
  await shot(gl, "09-dashboard-gl");
  if (emailActive) {
    await gl.goto(appUrl);
    await gl.selectOption('select[name="status"]', "konto_eroeffnet");
    await gl.click('button:has-text("Status speichern")');
    await gl.waitForSelector("text=Antragsstatus geändert");
    await gl.goto(`${BASE}/portfolio/${customerId}`);
    await confirmDialog(gl, "Ins Portfolio aufnehmen", "Aufnehmen");
    await gl.waitForTimeout(800);
    await gl.goto(`${BASE}/portfolio/${customerId}`);
    await gl.click('button:has-text("Stiftung hinzufügen")');
    await gl.selectOption('select[name="foundationId"]', { label: "Demo Freizügigkeitsstiftung A" });
    await gl.click('button:has-text("Speichern")');
    await gl.waitForSelector('section :text("Demo Freizügigkeitsstiftung A")');
    await gl.click('button:has-text("Neuer Geldeingang")');
    check(await gl.inputValue('select[aria-label="Stiftung"]') === "Demo Freizügigkeitsstiftung A", "Geldeingang: hinterlegte Stiftung ist vorausgewählt");
    await gl.fill('input[name="amount"]', "35'000.00");
    await gl.fill('input[name="receivedOn"]', "2026-11-20");
    await gl.click('button:has-text("Speichern")');
    await gl.waitForSelector('td:has-text("20.11.2026")');
    await gl.goto(`${BASE}/portfolio/${customerId}`);
    check(await gl.isVisible("text=CHF 35’000.00") || await gl.isVisible("text=CHF 35'000.00"), "Portfolio-Gesamtbetrag aus Transaktion berechnet");
    await shot(gl, "10-portfolio-detail");
    const ro = await adv.goto(`${BASE}/portfolio/${customerId}`);
    check(ro?.status() === 200 && !(await adv.isVisible('button:has-text("Neuer Geldeingang")')), "Berater: Portfolio nur lesend");
    await adv.goto(`${BASE}/portfolio`);
    check(!(await adv.isVisible("text=Eingegangene Gelder (Filter)")), "Berater: kein Gesamtbetrag über alle Kunden");
    await bo.goto(`${BASE}/pruefung/uebermittlungen?q=Fiktiv${suffix}`);
    check(!(await bo.isVisible("text=Konto eröffnet")) && (await bo.isVisible('td span:has-text("Rückmeldung erhalten")')), "Backoffice sieht „Konto eröffnet“ nicht, nur „Rückmeldung erhalten“");
    // free-text foundation on a money booking creates and links the foundation
    // one step: prepared foundation chosen directly in the booking, without "Stiftung hinzufügen"
    await gl.click('button:has-text("Neuer Geldeingang")');
    await gl.selectOption('select[aria-label="Stiftung"]', "Demo Sammelstiftung B");
    await gl.fill('input[name="amount"]', "500");
    await gl.fill('input[name="receivedOn"]', "2026-11-21");
    await gl.click('button:has-text("Speichern")');
    await gl.waitForSelector('section :text("Demo Sammelstiftung B")');
    check(await gl.isVisible("text=CHF 35'500.00") || await gl.isVisible("text=CHF 35’500.00"), "Geldeingang in einem Schritt: vorbereitete Stiftung auswählen und buchen");
    await gl.click('button:has-text("Neuer Geldeingang")');
    await gl.selectOption('select[aria-label="Stiftung"]', "__andere");
    await gl.fill('input[name="foundationName"]', `Neue Teststiftung ${suffix}`);
    await gl.fill('input[name="amount"]', "1000");
    await gl.fill('input[name="receivedOn"]', "2026-11-21");
    await gl.click('button:has-text("Speichern")');
    await gl.waitForSelector(`section :text("Neue Teststiftung ${suffix}")`);
    check(await gl.isVisible("text=CHF 36'500.00") || await gl.isVisible("text=CHF 36’500.00"), "Geldeingang mit frei eingetragener Stiftung gebucht");
    await gl.goto(`${BASE}/dashboard?jahr=2026&monat=11`);
    check(await gl.isVisible("text=Auswertung nach Zeitraum") && (await gl.isVisible("text=Eingegangene Gelder · November 2026")), "GL-Dashboard: Auswertung nach Monat und Jahr");
    await shot(gl, "12-dashboard-auswertung");
    await gl.goto(`${BASE}${appUrl.slice(BASE.length)}`);
    check((await gl.isVisible('h2:has-text("Antwort der Zentralstelle")')) && responseHref !== "" && (await gl.request.get(BASE + responseHref)).status() === 200, "GL: Antwort der Zentralstelle im Antrag einsehbar");
    await gl.goto(`${BASE}/kunden?status=konto_eroeffnet`);
    const glOpened = (await gl.isVisible(`a[href="/kunden/${customerId}"]`)) && (await gl.isVisible('td span:has-text("Konto eröffnet")'));
    await gl.goto(`${BASE}/kunden?status=rueckmeldung_erhalten`);
    check(glOpened && !(await gl.isVisible(`a[href="/kunden/${customerId}"]`)), "Kundenstatus „Konto eröffnet“ nach Kontoeröffnung, Filter greift");
    await bo.goto(`${BASE}/kunden?status=rueckmeldung_erhalten`);
    check((await bo.isVisible(`a[href="/kunden/${customerId}"]`)) && !(await bo.isVisible('td span:has-text("Konto eröffnet")')), "Backoffice: Kundenstatus bleibt „Rückmeldung erhalten“");
    await gl.goto(`${BASE}/kunden?q=Fiktiv${suffix}`);
    await gl.selectOption('select[name="konto"]', "eroeffnet");
    await gl.waitForURL(/konto=eroeffnet/);
    const openedHit = (await gl.isVisible(`a[href="/kunden/${customerId}"]`)) && gl.url().includes(`q=Fiktiv${suffix}`);
    await gl.selectOption('select[name="konto"]', "offen");
    await gl.waitForURL(/konto=offen/);
    const notOpenedHit = await gl.isVisible(`a[href="/kunden/${customerId}"]`);
    check(openedHit && !notOpenedHit, "GL: Filter Kontoeröffnung aktualisiert automatisch und ist mit der Suche kombinierbar");
    check(!(await adv.goto(`${BASE}/kunden`).then(() => adv.isVisible('select[name="konto"]'))), "Berater: kein Filter Kontoeröffnung");
    await gl.goto(`${BASE}/kunden/${customerId}`);
    check(await gl.isVisible("text=Vollmacht inkl. ID und Unterschrift (PDF)"), "GL: Vollmacht-PDF in der Kundenakte herunterladbar");
    const pdfHref = await gl.getAttribute('a:has-text("Vollmacht inkl. ID und Unterschrift")', "href");
    const pdfRes = await gl.request.get(BASE + pdfHref);
    check(pdfRes.status() === 200 && (await pdfRes.body()).subarray(0, 4).toString() === "%PDF", "GL: Download liefert das PDF");
    await gl.goto(`${BASE}/kunden/${customerId}?tab=dokumente`);
    const docHrefs = await gl.$$eval('td a:has-text("Öffnen")', (as) => as.map((a) => a.getAttribute("href")!));
    check(docHrefs.length >= 3, "GL: Ausweis und Unterschrift einsehbar");
    const advCodes = await Promise.all(docHrefs.map(async (h) => (await adv.request.get(BASE + h)).status()));
    check(advCodes.every((c) => c === 404), "Berater: Ausweis/Unterschrift per API-URL → 404");
    const bglCodes = await Promise.all(docHrefs.map(async (h) => (await bgl.request.get(BASE + h)).status()));
    check(bglCodes.every((c) => c === 404), "Broker GL: Ausweis/Unterschrift per API-URL → 404");
    await gl.goto(`${BASE}/antraege?status=konto_eroeffnet`);
    const inOutcome = await gl.isVisible(`a[href="/antraege/${appId}"]`);
    await gl.goto(`${BASE}/antraege?status=r:neu_eingegangen`);
    const inReview = await gl.isVisible(`a[href="/antraege/${appId}"]`);
    check(inOutcome && !inReview, "GL: Anträge nach Status filtern");
  }
  // new broker firm directly in the user form
  await gl.goto(`${BASE}/mitarbeiter/neu`);
  const stamp = Date.now().toString().slice(-6);
  await gl.fill('input[name="firstName"]', "Nina");
  await gl.fill('input[name="lastName"]', "Neufirma" + stamp);
  await gl.fill('input[name="email"]', `nina${stamp}@gamma.example.ch`);
  await gl.fill('input[name="phone"]', `+4179111${stamp.slice(0, 4)}`);
  await gl.selectOption('select[name="role"]', "broker_gl");
  await gl.selectOption('select[name="brokerFirmId"]', "__neu");
  await gl.fill('input[name="newBrokerName"]', "Demo Broker Gamma " + stamp);
  await gl.fill('input[name="password"]', "Demo-Passwort-2026!");
  await gl.click('button:has-text("Benutzer erstellen")');
  await gl.waitForURL("**/mitarbeiter/*?neu=1");
  await gl.goto(`${BASE}/mitarbeiter/broker`);
  check(await gl.isVisible(`text=Demo Broker Gamma ${stamp}`), "Neue Brokerfirma beim Benutzer anlegen");
  // 9) Delete customers: complete deletion without business records, lock with retention duty
  {
    const sfx = Date.now().toString().slice(-5);
    const d = "756" + sfx + "4321";
    let sm = 0;
    for (let i = 0; i < 12; i++) sm += Number(d[i]) * (i % 2 === 0 ? 1 : 3);
    await adv.goto(`${BASE}/kunden/neu`);
    await adv.fill('input[name="firstName"]', "Lösch");
    await adv.fill('input[name="lastName"]', `Testkunde${sfx}`);
    await adv.fill('input[name="birthDate"]', "1980-01-01");
    await adv.fill('input[name="ahvNumber"]', d + ((10 - (sm % 10)) % 10));
    await adv.fill('input[name="street"]', "Testweg 2");
    // PLZ fills in the locality; several localities can be picked with one click
    await adv.fill('input[name="postalCode"]', "6300");
    await adv.waitForFunction(() => (document.querySelector('input[name="city"]') as HTMLInputElement).value !== "");
    const autoCity = await adv.inputValue('input[name="city"]');
    await adv.click('button:has-text("Zugerberg")');
    const picked = await adv.inputValue('input[name="city"]');
    await adv.fill('input[name="city"]', "Eigener Ort");
    await adv.fill('input[name="postalCode"]', "8000");
    await adv.waitForTimeout(300);
    check(autoCity === "Zug" && picked === "Zugerberg" && (await adv.inputValue('input[name="city"]')) === "Eigener Ort", "PLZ füllt Wohnort automatisch, Auswahl bei mehreren Orten, eigene Eingabe bleibt");
    await adv.fill('input[name="city"]', "");
    await adv.fill('input[name="postalCode"]', "800");
    await adv.fill('input[name="postalCode"]', "8302");
    await adv.waitForFunction(() => (document.querySelector('input[name="city"]') as HTMLInputElement).value === "Kloten");
    await adv.fill('input[name="phone"]', `079 444 ${sfx.slice(0, 2)} ${sfx.slice(2, 4)}`);
    await adv.fill('input[name="email"]', `del${sfx}@example.ch`);
    await adv.click('button:has-text("Kunde erfassen")');
    await adv.waitForURL("**/kunden/*?neu=1");
    const delId = adv.url().split("/kunden/")[1].split("?")[0];
    check(!(await adv.isVisible('button:has-text("Kunde löschen")')), "Berater: keine Löschfunktion (Rechtesystem)");
    await gl.goto(`${BASE}/kunden?q=Testkunde${sfx}`);
    await gl.click(`button[aria-label="Kunde Lösch Testkunde${sfx} löschen"]`);
    await gl.waitForSelector("text=keine geschäftsrelevanten Vorgänge");
    check(await gl.isDisabled('dialog[open] button:has-text("Endgültig löschen")'), "Löschen erst nach Eintippen des Namens möglich");
    await gl.fill('dialog[open] input[name="confirmName"]', `Lösch Testkunde${sfx}`);
    await gl.click('dialog[open] button:has-text("Endgültig löschen")');
    await gl.waitForURL("**/kunden?geloescht=ja");
    await gl.goto(`${BASE}/suche?q=Testkunde${sfx}`);
    check(!(await gl.isVisible(`a[href="/kunden/${delId}"]`)) && (await adv.goto(`${BASE}/kunden/${delId}`))?.status() === 404, "Kunde ohne Vorgänge vollständig gelöscht (Liste, Suche, Akte)");

    // main test customer has a signed form, transmission and money → lock instead of delete
    await gl.goto(`${BASE}/kunden/${customerId}`);
    await gl.click('button:has-text("Kunde löschen")');
    await gl.waitForSelector("text=Aufbewahrungspflicht:");
    await shot(gl, "13-kunde-loeschen-sperren");
    await gl.fill('dialog[open] input[name="reason"]', "E2E-Test");
    await gl.fill('dialog[open] input[name="confirmName"]', `Testa Fiktiv${suffix}`);
    await gl.click('dialog[open] button:has-text("Endgültig löschen und sperren")');
    await gl.waitForURL("**/kunden?geloescht=gesperrt");
    const hidden =
      !(await gl.isVisible(`a[href="/kunden/${customerId}"]`)) &&
      (await adv.goto(customerUrl))?.status() === 404 &&
      (await bgl.goto(customerUrl))?.status() === 404 &&
      (await gl.goto(`${BASE}/kunden/${customerId}`))?.status() === 404;
    await gl.goto(`${BASE}/antraege?ansicht=alle`);
    check(hidden && !(await gl.isVisible(`a[href="/antraege/${appId}"]`)), "Kunde mit Vorgängen gesperrt: überall ausgeblendet");
    await gl.goto(`${BASE}/kunden/gesperrt`);
    check(await gl.isVisible(`text=Fiktiv${suffix} Testa`) && (await gl.isVisible("text=E2E-Test")), "Gesperrter Kunde im Archiv (Aufbewahrung)");
    const archiveForBo = await bo.goto(`${BASE}/kunden/gesperrt`);
    check(archiveForBo?.url().includes("/kein-zugriff"), "Backoffice: kein Zugriff auf gesperrte Kunden");
    await gl.click('button:has-text("Wiederherstellen")');
    await gl.click('dialog[open] button:has-text("Wiederherstellen")');
    await gl.waitForTimeout(800);
    check((await adv.goto(customerUrl))?.status() === 200, "Gesperrter Kunde wiederhergestellt");
  }
  await gl.goto(`${BASE}/einstellungen/rollen`);
  await shot(gl, "11-rollen");
  await browser.close();
  console.log(failures === 0 ? "\nALLE PRÜFUNGEN BESTANDEN" : `\n${failures} PRÜFUNG(EN) FEHLGESCHLAGEN`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
