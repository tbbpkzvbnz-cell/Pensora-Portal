/**
 * End-to-end test of the time tracking and vacation module with fictitious demo users.
 * Same requirements as flow.ts (dev server with SMS_PROVIDER=dev-log, seeded demo users, Chrome).
 * Uses today's date: run it on a day on which the demo users did not clock in yet (fresh demo database),
 * or set RESET_DB=postgres://… to clear the demo users' time data first.
 *   BASE=http://localhost:3100 DEV_LOG=/tmp/dev.log npx tsx tests/e2e/zeiterfassung.ts
 */
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright-core";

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

/** Login with or without SMS code (works before and after the 2FA change for GL/back office). */
async function login(browser: Browser, email: string, phone: string, mobile = false) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "de-CH" } : { viewport: { width: 1440, height: 1000 }, locale: "de-CH" });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name="identifier"]', email);
  await page.fill('input[name="password"]', PW);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/(login\/code|dashboard)/);
  if (page.url().includes("/login/code")) {
    await page.waitForTimeout(300);
    await page.fill('input[name="code"]', lastCode(phone));
    await page.click('button[type="submit"]:has-text("Anmelden")');
    await page.waitForURL("**/dashboard");
  }
  return page;
}

const status = async (p: Page) => (await p.textContent('[data-testid="work-status"]'))?.trim() ?? "";
async function clickAndWait(p: Page, button: string, expectStatus: string) {
  await p.click(`button:has-text("${button}")`);
  await p.waitForFunction((s) => document.querySelector('[data-testid="work-status"]')?.textContent?.includes(s), expectStatus, { timeout: 15000 });
}
const navHasTime = (p: Page) => p.isVisible('aside nav >> text="Zeiterfassung"');

async function main() {
  if (process.env.RESET_DB) {
    const postgres = (await import("postgres")).default;
    const sql = postgres(process.env.RESET_DB);
    await sql`delete from time_work_days where user_id in (select id from users where email like '%example.ch')`;
    await sql`delete from time_absences where user_id in (select id from users where email like '%example.ch')`;
    await sql`delete from time_schedules where user_id in (select id from users where email like '%example.ch')`;
    await sql`delete from time_vacation_entitlements where user_id in (select id from users where email like '%example.ch')`;
    await sql`delete from rate_limits where key like 'login%'`; // many logins from one IP in a row
    await sql.end();
  }
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });

  // 1) External brokers: no menu entry, pages and export blocked
  for (const [email, phone, label] of [["gl@alpha.example.ch", "+41790000005", "Broker GL"], ["bruno@alpha.example.ch", "+41790000006", "Broker Berater"]]) {
    const p = await login(browser, email, phone);
    check(!(await navHasTime(p)), `${label}: kein Menüpunkt Zeiterfassung`);
    for (const path of ["/zeiterfassung", "/zeiterfassung/ferien", "/zeiterfassung/mitarbeiter", "/zeiterfassung/abwesenheiten"]) {
      await p.goto(`${BASE}${path}`);
      check(p.url().includes("/kein-zugriff"), `${label}: ${path} gesperrt`);
    }
    const res = await p.request.get(`${BASE}/api/zeiterfassung/export?monat=2026-01`);
    check(res.status() === 403, `${label}: Export der Arbeitszeiten gesperrt`);
    await p.context().close();
  }

  // 2) Pensora advisor: the four actions
  const adv = await login(browser, "berater@demo.example.ch", "+41790000004");
  check(await navHasTime(adv), "Pensora Berater: Menüpunkt Zeiterfassung");
  await adv.goto(`${BASE}/zeiterfassung/mitarbeiter`);
  check(adv.url().includes("/kein-zugriff"), "Pensora Berater: GL-Verwaltung gesperrt");
  check((await adv.request.get(`${BASE}/api/zeiterfassung/export?monat=2026-01`)).status() === 403, "Pensora Berater: Export gesperrt");
  await adv.goto(`${BASE}/zeiterfassung`);
  check(!(await adv.isVisible('nav >> text="Mitarbeiter"')), "Pensora Berater: keine Verwaltungs-Tabs");
  check((await status(adv)) === "Nicht eingeloggt", "Status zu Beginn: Nicht eingeloggt");
  const stale = await adv.context().newPage();
  await stale.goto(`${BASE}/zeiterfassung`);
  await clickAndWait(adv, "Einloggen", "Am Arbeiten");
  check(await adv.isVisible("text=Eingeloggt – die Arbeitszeit läuft."), "Einloggen: Zeitmessung gestartet");
  // a second tab with the old state must not create a second recording
  await stale.click('button:has-text("Einloggen")');
  await stale.waitForSelector('[role="alert"]:has-text("bereits eingeloggt")');
  check(true, "Doppeltes Einloggen wird verhindert");
  await stale.close();
  await adv.reload();
  check((await status(adv)) === "Am Arbeiten", "Status bleibt nach Neuladen erhalten");
  const startShown = await adv.textContent('dt:has-text("Startzeit heute") + dd');
  check(/^\d{2}:\d{2}$/.test(startShown?.trim() ?? ""), "Startzeit wird angezeigt");
  await adv.waitForTimeout(2200);
  const net1 = await adv.textContent('dt:has-text("Nettoarbeitszeit") + dd');
  check(net1 !== "00:00:00", "Arbeitszeit läuft weiter");
  await clickAndWait(adv, "Abmelden für die Pause", "In Pause");
  check(await adv.isDisabled('button:has-text("Einloggen")') && await adv.isDisabled('button:has-text("Abmelden für die Pause")'), "In Pause: nur Wieder anmelden / Feierabend möglich");
  const netAtPause = await adv.textContent('dt:has-text("Nettoarbeitszeit") + dd');
  await adv.waitForTimeout(2500);
  check((await adv.textContent('dt:has-text("Nettoarbeitszeit") + dd')) === netAtPause, "Pausenzeit zählt nicht als Arbeitszeit");
  check((await adv.textContent('dt:has-text("Pausenzeit") + dd')) !== "00:00:00", "Pausenzeit wird angezeigt");
  await clickAndWait(adv, "Wieder anmelden", "Am Arbeiten");
  await shot(adv, "z01-zeiterfassung-am-arbeiten");

  // re-login keeps the running recording
  const adv2 = await login(browser, "berater@demo.example.ch", "+41790000004");
  await adv2.goto(`${BASE}/zeiterfassung`);
  check((await status(adv2)) === "Am Arbeiten", "Erneuter Login setzt die laufende Erfassung nicht zurück");
  await adv2.context().close();

  await adv.click('button:has-text("Feierabend")');
  await adv.click('button:has-text("Ja, Feierabend")');
  await adv.waitForFunction(() => document.querySelector('[data-testid="work-status"]')?.textContent?.includes("Feierabend"), null, { timeout: 15000 });
  check(await adv.isDisabled('button:has-text("Einloggen")'), "Nach Feierabend kein erneutes Einloggen am selben Tag");
  const netEnd = await adv.textContent('dt:has-text("Nettoarbeitszeit") + dd');
  await adv.waitForTimeout(2200);
  check((await adv.textContent('dt:has-text("Nettoarbeitszeit") + dd')) === netEnd, "Nach Feierabend läuft die Zeit nicht weiter");
  check(/[−+±]\d+:\d{2} h/.test((await adv.textContent('dt:has-text("Tagessaldo") + dd')) ?? ""), "Tagessaldo wird berechnet");
  check(await adv.isVisible("text=Monatsübersicht") && (await adv.isVisible("text=Erfasste Arbeitstage")), "Monatsübersicht sichtbar");
  await adv.click('a[aria-label="Vorheriger Monat"]');
  await adv.waitForURL(/monat=\d{4}-\d{2}/);
  check(await adv.isVisible('[data-testid="month-label"]'), "Vergangene Monate abrufbar");
  check(!(await adv.isVisible("text=Korrigieren")), "Mitarbeiter kann eigene Zeiten nicht korrigieren");

  // vacation request
  await adv.goto(`${BASE}/zeiterfassung/ferien`);
  const y = new Date().getFullYear() + 1;
  // Monday–Friday of the first full week in March next year
  let mon = new Date(Date.UTC(y, 2, 1));
  while (mon.getUTCDay() !== 1) mon = new Date(mon.getTime() + 86_400_000);
  const iso = (offset: number) => new Date(mon.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  await adv.fill('input[name="startDate"]', iso(0));
  await adv.fill('input[name="endDate"]', iso(4));
  await adv.click('button:has-text("Ferien beantragen")');
  await adv.waitForSelector("text=Ferienantrag gestellt");
  check(await adv.isVisible("text=Beantragt"), "Ferienantrag gestellt (Status Beantragt)");
  await adv.fill('input[name="startDate"]', iso(2));
  await adv.click('button:has-text("Ferien beantragen")');
  await adv.waitForSelector("text=bereits eine Abwesenheit");
  check(true, "Überschneidende Ferienanträge werden verhindert");
  await shot(adv, "z02-meine-ferien");

  // 3) Back office: has time tracking, no management
  const bo = await login(browser, "backoffice@demo.example.ch", "+41790000002", true);
  await bo.goto(`${BASE}/zeiterfassung`);
  check(bo.url().endsWith("/zeiterfassung"), "Backoffice: Zeiterfassung zugänglich");
  await clickAndWait(bo, "Einloggen", "Am Arbeiten");
  await shot(bo, "z03-zeiterfassung-mobil");
  await bo.goto(`${BASE}/zeiterfassung/abwesenheiten`);
  check(bo.url().includes("/kein-zugriff"), "Backoffice: Abwesenheitsverwaltung gesperrt");
  await bo.context().close();

  // 4) Pensora GL: overview, correction, target time, entitlement, approval, export
  const gl = await login(browser, "gl@demo.example.ch", "+41790000001");
  await gl.goto(`${BASE}/zeiterfassung/mitarbeiter`);
  check(await gl.isVisible("text=Pensora Paul") && (await gl.isVisible("text=Backoffice Boris")), "GL: Übersicht zeigt Pensora-Mitarbeiter und Backoffice");
  check(!(await gl.isVisible("text=Alpha Bruno")) && !(await gl.isVisible("text=Alpha-Chef Anna")), "GL: externe Broker nicht in der Zeiterfassung");
  await shot(gl, "z04-gl-uebersicht");
  check(!(await gl.isVisible("text=Leitung Gabriela")), "GL: erscheint selbst nicht in der Zeiterfassung");
  await gl.goto(`${BASE}/zeiterfassung`);
  check(gl.url().includes("/zeiterfassung/mitarbeiter") && !(await gl.isVisible("text=Meine Arbeitszeit")), "GL: keine eigene Arbeitszeiterfassung, direkt zur Mitarbeiterübersicht");
  await gl.goto(`${BASE}/zeiterfassung/mitarbeiter`);
  const csv = await (await gl.request.get(`${BASE}/api/zeiterfassung/export?monat=${new Date().toISOString().slice(0, 7)}`)).text();
  check(csv.includes("Pensora Paul") && csv.includes("Soll (h:mm)") && !csv.includes("Alpha"), "GL: CSV-Export der Monatsstunden");
  await gl.click('a:has-text("Pensora Paul")');
  await gl.waitForURL(/\/zeiterfassung\/mitarbeiter\/[0-9a-f-]{36}/);
  const empUrl = gl.url().split("?")[0];
  await gl.click('a:has-text("Korrigieren")');
  await gl.waitForSelector("text=Grund der Korrektur");
  await gl.fill('input[name="start"]', "08:00");
  await gl.fill('input[name="end"]', "17:00");
  await gl.fill('input[name="b0Start"]', "12:00");
  await gl.fill('input[name="b0End"]', "12:45");
  for (const i of [1, 2, 3]) { await gl.fill(`input[name="b${i}Start"]`, ""); await gl.fill(`input[name="b${i}End"]`, ""); }
  await gl.click('button:has-text("Korrektur speichern")');
  await gl.waitForSelector("text=Grund der Korrektur angeben");
  check(true, "GL: Korrektur ohne Grund wird abgelehnt");
  await gl.fill('textarea[name="reason"]', "Test: Einstempeln vergessen");
  await gl.click('button:has-text("Korrektur speichern")');
  await gl.waitForSelector("text=Arbeitszeit gespeichert und protokolliert");
  await gl.reload();
  const todayRow = gl.locator("tr", { has: gl.locator('text="Korrigieren"') }).first();
  const rowText = (await todayRow.textContent()) ?? "";
  check(rowText.includes("08:00") && rowText.includes("17:00") && rowText.includes("0:45") && rowText.includes("8:15"), "GL: korrigierte Zeiten, Pause abgezogen (Netto 8:15)");
  check(rowText.includes("+0:15"), "Tagessaldo nach Korrektur +0:15 bei 8 h Soll");
  check(await gl.isVisible("text=Test: Einstempeln vergessen"), "Korrektur mit Benutzer und Zeitstempel protokolliert");

  await gl.fill('input[name="fri"]', "4:00");
  await gl.fill('input[name="validFrom"]', `${y}-01-01`);
  await gl.click('button:has-text("Sollzeit speichern")');
  await gl.waitForSelector("text=Sollarbeitszeit gespeichert");
  check(true, "GL: individuelle Sollzeit pro Wochentag hinterlegt");
  await gl.fill('input[name="year"]', String(y));
  await gl.fill('input[name="days"]', "25");
  await gl.click('button:has-text("Anspruch speichern")');
  await gl.waitForSelector("text=Ferienanspruch gespeichert");
  check(true, "GL: Ferienanspruch hinterlegt");

  await gl.goto(`${BASE}/zeiterfassung/abwesenheiten`);
  check(await gl.isVisible("text=Ausstehende Ferienanträge (1)"), "GL: ausstehender Ferienantrag sichtbar");
  await gl.click('button:has-text("Genehmigen")');
  await gl.click('dialog[open] button[type="submit"]:has-text("Genehmigen")');
  await gl.waitForSelector("text=Ausstehende Ferienanträge (0)");
  check(true, "GL: Ferien genehmigt");
  await gl.selectOption('select[name="userId"]', { label: "Backoffice Boris" });
  await gl.selectOption('select[name="type"]', "krankheit");
  await gl.fill('input[name="startDate"]', `${y}-02-02`);
  await gl.click('button:has-text("Abwesenheit erfassen")');
  await gl.waitForSelector("text=Abwesenheit erfasst");
  check(true, "GL: Krankheit erfasst");
  await shot(gl, "z05-gl-abwesenheiten");

  // vacation account for next year: 5 days Mon–Fri, Friday has 4 h target -> still a working day
  await gl.goto(`${empUrl}?monat=${y}-03`);
  const vacText = (await gl.textContent("body")) ?? "";
  check(vacText.includes("Ferienanspruch " + y) && vacText.includes("25 Tage") && vacText.includes("20 Tage"), "Ferienkonto: 25 Tage Anspruch, 5 genehmigt → 20 verfügbar");
  const mar = gl.locator(`tr[data-date="${iso(1)}"]`);
  check(((await mar.textContent()) ?? "").includes("Ferien"), "Genehmigte Ferien erscheinen in der Arbeitszeit");
  check(((await gl.locator(`tr[data-date="${iso(4)}"]`).textContent()) ?? "").includes("0:00"), "Kein Soll während genehmigter Ferien");
  const empExport = await (await gl.request.get(`${BASE}/api/zeiterfassung/export?monat=${y}-03&mitarbeiter=${empUrl.split("/").pop()}`)).text();
  check(empExport.includes("Ferien") && empExport.includes("Total"), "GL: Tagesexport pro Mitarbeiter");
  await shot(gl, "z06-gl-mitarbeiter");

  // role settings: time permissions cannot be granted to external brokers
  await gl.goto(`${BASE}/einstellungen/rollen`);
  const brokerToggle = gl.locator('button[aria-label^="Eigene Arbeitszeit und Ferien erfassen (nur Pensora-Rollen) für Externe Broker GL"]');
  check(await brokerToggle.isDisabled(), "Rechteverwaltung: Zeiterfassung für Broker nicht freischaltbar");

  // advisor sees approval
  const adv3 = await login(browser, "berater@demo.example.ch", "+41790000004");
  await adv3.goto(`${BASE}/zeiterfassung/ferien?jahr=${y}`);
  check(await adv3.isVisible("text=Genehmigt"), "Mitarbeiter sieht genehmigte Ferien");
  check(((await adv3.textContent("body")) ?? "").includes("20 Tage"), "Mitarbeiter sieht verbleibendes Ferienguthaben");

  await browser.close();
  console.log(failures === 0 ? "\nALLE PRÜFUNGEN BESTANDEN" : `\n${failures} PRÜFUNG(EN) FEHLGESCHLAGEN`);
  process.exit(failures === 0 ? 0 : 1);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
