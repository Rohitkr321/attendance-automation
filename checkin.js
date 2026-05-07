require("dotenv").config();

const fs = require("fs/promises");
const path = require("path");
const puppeteer = require("puppeteer");

const BASE_URL = process.env.ENTRIES_URL || "https://generalaeronautics.entries.ai/";
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS || 60000);
const HEADLESS = parseBoolean(process.env.HEADLESS, true);
const DRY_RUN = parseBoolean(process.env.DRY_RUN, false);
const ARTIFACTS_DIR = path.join(__dirname, "artifacts");
const GEO_LATITUDE = parseOptionalNumber(process.env.GEO_LATITUDE);
const GEO_LONGITUDE = parseOptionalNumber(process.env.GEO_LONGITUDE);
const GEO_ACCURACY = parseOptionalNumber(process.env.GEO_ACCURACY) || 50;

const LOGIN_SELECTORS = {
  email: "#login_email",
  password: "#login_password",
  submit: "#login-button",
};

const ATTENDANCE_SELECTOR = "#checkinout";
const REQUESTED_ACTION = normalizeRequestedAction(
  process.argv[2] || process.env.ACTION || "auto"
);

function parseBoolean(value, defaultValue) {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }

  return ["1", "true", "yes", "on"].includes(String(value).trim().toLowerCase());
}

function normalizeRequestedAction(value) {
  const normalized = String(value).trim().toLowerCase().replace(/[\s_-]+/g, "");

  if (["auto", "checkin", "checkout"].includes(normalized)) {
    return normalized;
  }

  throw new Error(
    'Invalid action. Use "auto", "checkin", or "checkout" (for example: `node checkin.js checkin`).'
  );
}

function parseOptionalNumber(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const parsed = Number(value);

  if (Number.isNaN(parsed)) {
    throw new Error(`Expected a numeric value but received "${value}"`);
  }

  return parsed;
}

function formatAction(action) {
  return action === "checkin" ? "Check In" : "Check Out";
}

function normalizeAvailableAction(label) {
  const text = String(label || "").trim().toLowerCase().replace(/\s+/g, " ");

  if (text === "check in") {
    return "checkin";
  }

  if (text === "check out") {
    return "checkout";
  }

  return null;
}

async function ensureRequiredConfig() {
  const missing = [];

  if (!process.env.EMAIL) {
    missing.push("EMAIL");
  }

  if (!process.env.PASSWORD) {
    missing.push("PASSWORD");
  }

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
}

async function saveDebugArtifacts(page, label) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const baseName = `${timestamp}-${label}`;

  await fs.mkdir(ARTIFACTS_DIR, { recursive: true });

  const screenshotPath = path.join(ARTIFACTS_DIR, `${baseName}.png`);
  const htmlPath = path.join(ARTIFACTS_DIR, `${baseName}.html`);

  try {
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await fs.writeFile(htmlPath, await page.content(), "utf8");
    console.log(`Saved debug artifacts to ${screenshotPath} and ${htmlPath}`);
  } catch (artifactError) {
    console.log("Could not save debug artifacts:", artifactError.message);
  }
}

async function login(page) {
  await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
  console.log(`Opened ${page.url()}`);

  await page.waitForSelector(LOGIN_SELECTORS.email, {
    visible: true,
    timeout: TIMEOUT_MS,
  });

  await page.waitForSelector(LOGIN_SELECTORS.password, {
    visible: true,
    timeout: TIMEOUT_MS,
  });

  await page.locator(LOGIN_SELECTORS.email).fill(process.env.EMAIL);
  await page.locator(LOGIN_SELECTORS.password).fill(process.env.PASSWORD);

  console.log("Credentials entered");

  await page.click(LOGIN_SELECTORS.submit);
  console.log("Login submitted");

  try {
    await page.waitForSelector(ATTENDANCE_SELECTOR, {
      visible: true,
      timeout: TIMEOUT_MS,
    });
  } catch (error) {
    const loginMessage = await page.evaluate(() => {
      const selectors = [
        ".alert",
        ".alert-danger",
        ".indicator-pill",
        ".text-danger",
        ".invalid-feedback",
        ".msgprint",
      ];

      return selectors
        .flatMap((selector) =>
          Array.from(document.querySelectorAll(selector)).map((node) =>
            (node.textContent || "").replace(/\s+/g, " ").trim()
          )
        )
        .filter(Boolean)
        .join(" | ");
    });

    throw new Error(
      loginMessage
        ? `Login did not reach the dashboard. Page message: ${loginMessage}`
        : `Login did not reach the dashboard. Current URL: ${page.url()}`
    );
  }

  console.log(`Dashboard ready at ${page.url()}`);
}

async function configureGeolocation(browser, page) {
  if (GEO_LATITUDE === null || GEO_LONGITUDE === null) {
    return false;
  }

  const origin = new URL(BASE_URL).origin;

  await browser.defaultBrowserContext().overridePermissions(origin, ["geolocation"]);
  await page.setGeolocation({
    latitude: GEO_LATITUDE,
    longitude: GEO_LONGITUDE,
    accuracy: GEO_ACCURACY,
  });

  console.log(
    `Geolocation configured for automation at ${GEO_LATITUDE}, ${GEO_LONGITUDE} (accuracy ${GEO_ACCURACY}m)`
  );

  return true;
}

async function getGeolocationPermissionState(page) {
  return page.evaluate(async () => {
    if (!navigator.permissions || !navigator.permissions.query) {
      return "unsupported";
    }

    try {
      const result = await navigator.permissions.query({ name: "geolocation" });
      return result.state;
    } catch (error) {
      return "unsupported";
    }
  });
}

async function getAvailableAction(page) {
  const label = await page.$eval(
    ATTENDANCE_SELECTOR,
    (node) => (node.textContent || "").replace(/\s+/g, " ").trim()
  );

  const action = normalizeAvailableAction(label);

  if (!action) {
    throw new Error(`Could not understand the attendance action label: "${label}"`);
  }

  return action;
}

async function getAttendanceSummary(page) {
  return page.evaluate(() => {
    const bodyText = (document.body.innerText || "").replace(/\s+/g, " ").trim();
    const match = bodyText.match(/Checked (In|Out)\s*:\s*([0-9:\- ]+)/i);

    return match ? `Checked ${match[1]}: ${match[2].trim()}` : null;
  });
}

async function performAttendanceAction(page) {
  const availableAction = await getAvailableAction(page);
  const desiredAction = REQUESTED_ACTION === "auto" ? availableAction : REQUESTED_ACTION;

  console.log(`Dashboard currently shows: ${formatAction(availableAction)}`);
  console.log(`Requested action: ${formatAction(desiredAction)}`);

  const currentSummary = await getAttendanceSummary(page);

  if (currentSummary) {
    console.log(currentSummary);
  }

  if (availableAction !== desiredAction) {
    console.log(
      `Skipping click because the account is already in the opposite state. Nothing to do for ${formatAction(desiredAction)}.`
    );
    return;
  }

  if (DRY_RUN) {
    console.log(`Dry run enabled. Would click ${formatAction(desiredAction)}.`);
    return;
  }

  const geolocationPermissionState = await getGeolocationPermissionState(page);

  if (HEADLESS && GEO_LATITUDE === null && GEO_LONGITUDE === null && geolocationPermissionState !== "granted") {
    throw new Error(
      "Live attendance requires browser geolocation. Set GEO_LATITUDE and GEO_LONGITUDE for automation, or run headful locally and allow the location prompt."
    );
  }

  const expectedCurrentLabel = formatAction(desiredAction);

  await page.click(ATTENDANCE_SELECTOR);
  console.log(`${expectedCurrentLabel} clicked`);

  await page.waitForFunction(
    ({ selector, currentLabel }) => {
      const node = document.querySelector(selector);

      if (!node) {
        return false;
      }

      const label = (node.textContent || "").replace(/\s+/g, " ").trim();
      return Boolean(label) && label !== currentLabel;
    },
    { timeout: TIMEOUT_MS },
    {
      selector: ATTENDANCE_SELECTOR,
      currentLabel: expectedCurrentLabel,
    }
  );

  const nextAction = await getAvailableAction(page);
  console.log(`Attendance updated. Dashboard now shows: ${formatAction(nextAction)}`);

  const nextSummary = await getAttendanceSummary(page);

  if (nextSummary) {
    console.log(nextSummary);
  }
}

(async () => {
  let browser;
  let page;

  try {
    await ensureRequiredConfig();

    browser = await puppeteer.launch({
      headless: HEADLESS ? "new" : false,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      defaultViewport: {
        width: 1440,
        height: 900,
      },
    });

    page = await browser.newPage();
    await configureGeolocation(browser, page);
    page.setDefaultTimeout(TIMEOUT_MS);
    page.setDefaultNavigationTimeout(TIMEOUT_MS);

    page.on("dialog", async (dialog) => {
      console.log(`Browser dialog: ${dialog.message()}`);
      await dialog.accept();
    });

    await login(page);
    await performAttendanceAction(page);
  } catch (error) {
    console.error("ERROR:", error && error.stack ? error.stack : error);

    if (page) {
      await saveDebugArtifacts(page, "failure");
    }

    process.exitCode = 1;
  } finally {
    if (browser) {
      await browser.close();
    }
  }
})();
