import { spawn } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const local = process.env.MENTOR_LOCAL_DIR || path.resolve(".local/foundation");
const config = JSON.parse(readFileSync(path.join(local, "frontend.json")));
const app = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3203",
  ],
  {
    cwd: path.resolve("frontend"),
    env: { ...process.env, ...config },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let output = "";
app.stdout.on("data", (b) => (output += b));
app.stderr.on("data", (b) => (output += b));
const results = [];
let completed = false;
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch("http://127.0.0.1:3203/login")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  assert(ready, "Next production readiness");
  const routes = [
    {
      route: "/login",
      bn: "লগইন",
      en: "Sign In",
    },
    {
      route: "/register",
      bn: "অ্যাকাউন্ট তৈরি করুন",
      en: "Create Account",
    },
    {
      route: "/verify",
      bn: "অ্যাকাউন্ট যাচাই করুন",
      en: "Verify Account",
    },
  ];
  const localeChecks = [
    { locale: "bn", headers: {} },
    { locale: "en", headers: { cookie: "acm_locale=en" } },
  ];
  for (const { locale, headers } of localeChecks) {
    for (const entry of routes) {
      const r = await fetch("http://127.0.0.1:3203" + entry.route, { headers });
      assert.equal(r.status, 200);
      const html = await r.text();
      assert(
        new RegExp(`<html\\b[^>]*\\blang="${locale}"`).test(html),
        `Expected <html lang="${locale}"> for ${entry.route}`,
      );
      assert(
        /<html\b[^>]*\bdata-theme="light"/.test(html) &&
          !/<html\b[^>]*\bclass="[^"]*\bdark\b[^"]*"/.test(html),
        `Expected default light theme for ${entry.route} (${locale})`,
      );
      assert(
        html.includes(entry[locale]),
        `Expected ${locale} application content for ${entry.route}`,
      );
      if (entry.route === "/login") {
        assert(
          (html.includes('name="identifier"') ||
            html.includes('name="email"')) &&
            html.includes('name="password"'),
          `Actual login fields render (${locale})`,
        );
      }
      results.push({ route: entry.route, locale, status: r.status });
    }
  }
  const darkLogin = await fetch("http://127.0.0.1:3203/login", {
    headers: { cookie: "acm_theme=dark" },
  });
  assert.equal(darkLogin.status, 200);
  const darkHtml = await darkLogin.text();
  assert(
    /<html\b[^>]*\blang="bn"/.test(darkHtml) &&
      /<html\b[^>]*\bdata-theme="dark"/.test(darkHtml) &&
      /<html\b[^>]*\bclass="[^"]*\bdark\b[^"]*"/.test(darkHtml),
    "Expected dark theme cookie SSR contract on /login",
  );
  results.push({
    route: "/login",
    locale: "bn",
    theme: "dark",
    status: darkLogin.status,
  });
  const r = await fetch("http://127.0.0.1:3203/dashboard", {
    redirect: "manual",
  });
  assert([303, 307, 308].includes(r.status));
  assert(
    new URL(r.headers.get("location"), "http://127.0.0.1:3203").pathname ===
      "/login",
  );
  results.push({ route: "/dashboard", status: r.status, location: "/login" });
  console.log(
    "PASS: Next production startup; login/register/verify HTTP 200 (default bn + en locale + light/dark SSR); dashboard redirects unauthenticated to login",
  );
  completed = true;
} finally {
  if (app.exitCode === null && app.signalCode === null) {
    app.kill("SIGTERM");
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (app.exitCode === null && app.signalCode === null) {
          app.kill("SIGKILL");
        }
        resolve();
      }, 3000);
      timer.unref();
      app.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  mkdirSync("artifacts/frontend", { recursive: true });
  writeFileSync(
    "artifacts/frontend/http.json",
    JSON.stringify(
      {
        executed_at: new Date().toISOString(),
        status: completed ? "passed" : "failed",
        checks: results,
      },
      null,
      2,
    ),
  );
  writeFileSync(path.join(local, "frontend-http.private.log"), output, {
    mode: 0o600,
  });
}
