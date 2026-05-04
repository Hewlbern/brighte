import puppeteer, { Browser, Page } from "puppeteer";
import http from "http";

const APP_URL = process.env.APP_URL ?? "http://localhost:5173";
const API_URL = process.env.API_URL ?? "http://localhost:4000";

let browser: Browser;
let page: Page;

function apiPost(body: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      API_URL,
      { method: "POST", headers: { "Content-Type": "application/json" } },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => resolve(data));
      }
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

async function gqlApi(query: string, variables?: Record<string, unknown>) {
  const body = JSON.stringify({ query, variables });
  const raw = await apiPost(body);
  return JSON.parse(raw);
}

async function healthCheck(url: string, label: string) {
  try {
    await apiPost('{"query":"{ __typename }"}');
  } catch {
    throw new Error(
      `${label} at ${url} is not reachable. Start it before running UI tests.`
    );
  }
}

beforeAll(async () => {
  await healthCheck(API_URL, "Backend API");

  browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  page = await browser.newPage();
  page.setDefaultTimeout(15_000);

  const seedEmail = `ui-seed-${Date.now()}@test.com`;
  await gqlApi(
    `mutation Register($n: String!, $e: String!, $m: String!, $p: String!, $s: [String!]!) {
      register(name: $n, email: $e, mobile: $m, postcode: $p, services: $s) { id }
    }`,
    {
      n: "UI Seed Lead",
      e: seedEmail,
      m: "0412000000",
      p: "2000",
      s: ["delivery", "pick-up"],
    }
  );
}, 30_000);

afterAll(async () => {
  await browser?.close();
});

async function waitForText(text: string) {
  await page.waitForFunction(
    (t: string) => document.body.innerText.includes(t),
    {},
    text
  );
}

async function navigateToDashboard() {
  await page.goto(APP_URL, { waitUntil: "networkidle0" });
  await page.waitForSelector("table", { timeout: 15_000 });
}

async function navigateToForm() {
  await page.goto(APP_URL, { waitUntil: "networkidle0" });
  await page.click("nav button:nth-child(2)");
  await page.waitForSelector(".register-form");
  await page.waitForSelector(".checkbox-label", { timeout: 10_000 });
}

// ---------------------------------------------------------------------------
// Dashboard loads
// ---------------------------------------------------------------------------

describe("Dashboard", () => {
  it("loads and shows the Brighte Eats header", async () => {
    await page.goto(APP_URL, { waitUntil: "networkidle0" });
    const heading = await page.$eval("header h1", (el) => el.textContent);
    expect(heading).toBe("Brighte Eats");
  });

  it("shows the dashboard nav buttons", async () => {
    await page.goto(APP_URL, { waitUntil: "networkidle0" });
    const buttons = await page.$$eval("nav button", (els) =>
      els.map((el) => el.textContent)
    );
    expect(buttons).toContain("Dashboard");
    expect(buttons).toContain("Register Interest");
  });

  it("displays the leads table with column headers", async () => {
    await navigateToDashboard();
    const headers = await page.$$eval("thead th", (els) =>
      els.map((el) => el.textContent)
    );
    expect(headers).toEqual(["ID", "Name", "Email", "Services", "Registered"]);
  });

  it("shows the service type filter dropdown", async () => {
    await navigateToDashboard();
    const options = await page.$$eval("#service-filter option", (els) =>
      els.map((el) => el.textContent)
    );
    expect(options).toContain("All services");
    expect(options).toContain("Delivery");
    expect(options).toContain("Pick-up");
    expect(options).toContain("Payment");
  });

  it("shows pagination controls", async () => {
    await navigateToDashboard();
    const paginationText = await page.$eval(
      ".pagination",
      (el) => el.textContent
    );
    expect(paginationText).toContain("Page");
    expect(paginationText).toContain("total");
  });
});

// ---------------------------------------------------------------------------
// Registration form
// ---------------------------------------------------------------------------

describe("Register Interest form", () => {
  it("navigates to the registration form", async () => {
    await page.goto(APP_URL, { waitUntil: "networkidle0" });
    await page.click("nav button:nth-child(2)");
    await page.waitForSelector(".register-form");
    const heading = await page.$eval(
      ".register-form h2",
      (el) => el.textContent
    );
    expect(heading).toBe("Express Your Interest");
  });

  it("shows all form fields and service checkboxes", async () => {
    await navigateToForm();

    const inputs = await page.$$eval(
      ".register-form input:not([type=checkbox])",
      (els) => els.map((el) => el.getAttribute("id"))
    );
    expect(inputs).toEqual(
      expect.arrayContaining(["name", "email", "mobile", "postcode"])
    );

    const checkboxLabels = await page.$$eval(".checkbox-label", (els) =>
      els.map((el) => el.textContent?.trim())
    );
    expect(checkboxLabels).toContain("Delivery");
    expect(checkboxLabels).toContain("Pick-up");
    expect(checkboxLabels).toContain("Payment");
  });

  it("shows validation error when submitting with no services selected", async () => {
    await navigateToForm();

    await page.type("#name", "Test User");
    await page.type("#email", "uitest-noservice@test.com");
    await page.type("#mobile", "0412345678");
    await page.type("#postcode", "2000");

    await page.click('button[type="submit"]');

    await waitForText("Please select at least one service");
  });

  it("submits a valid registration and shows success message", async () => {
    await navigateToForm();

    const uniqueEmail = `uitest-${Date.now()}@test.com`;

    await page.type("#name", "UI Test Lead");
    await page.type("#email", uniqueEmail);
    await page.type("#mobile", "0412345678");
    await page.type("#postcode", "2000");

    const firstCheckbox = await page.$(".checkbox-group input[type=checkbox]");
    await firstCheckbox!.click();

    await page.click('button[type="submit"]');

    await waitForText("Your expression of interest has been submitted");
  });

  it("shows API error for duplicate email", async () => {
    const dupEmail = `uitest-dup-${Date.now()}@test.com`;

    await gqlApi(
      `mutation { register(name: "Dup", email: "${dupEmail}", mobile: "0412345678", postcode: "2000", services: ["delivery"]) { id } }`
    );

    await navigateToForm();

    await page.type("#name", "Duplicate");
    await page.type("#email", dupEmail);
    await page.type("#mobile", "0412345678");
    await page.type("#postcode", "2000");

    const firstCheckbox = await page.$(".checkbox-group input[type=checkbox]");
    await firstCheckbox!.click();

    await page.click('button[type="submit"]');

    await waitForText("already exists");
  });
});

// ---------------------------------------------------------------------------
// Lead detail view
// ---------------------------------------------------------------------------

describe("Lead detail", () => {
  it("clicking a lead row opens the detail view", async () => {
    await navigateToDashboard();
    await page.waitForSelector("table tbody tr");

    const leadName = await page.$eval(
      "table tbody tr:first-child td:nth-child(2)",
      (el) => el.textContent
    );

    await page.click("table tbody tr:first-child");

    await page.waitForSelector(".lead-detail");
    const detailName = await page.$eval(
      ".lead-detail h2",
      (el) => el.textContent
    );
    expect(detailName).toBe(leadName);
  });

  it("shows contact info and service interests on detail view", async () => {
    await navigateToDashboard();
    await page.waitForSelector("table tbody tr");
    await page.click("table tbody tr:first-child");
    await page.waitForSelector(".lead-detail");

    const cardHeadings = await page.$$eval(".detail-card h3", (els) =>
      els.map((el) => el.textContent)
    );
    expect(cardHeadings).toContain("Contact Information");
    expect(cardHeadings).toContain("Service Interests");
    expect(cardHeadings).toContain("Timestamps");

    const tags = await page.$$eval(".lead-detail .tag", (els) =>
      els.map((el) => el.textContent)
    );
    expect(tags.length).toBeGreaterThan(0);
  });

  it("back button returns to the dashboard", async () => {
    await navigateToDashboard();
    await page.waitForSelector("table tbody tr");
    await page.click("table tbody tr:first-child");
    await page.waitForSelector(".lead-detail");

    await page.click(".back-button");

    await page.waitForSelector("table");
    const heading = await page.$eval(
      ".leads-header h2",
      (el) => el.textContent
    );
    expect(heading).toBe("Leads Dashboard");
  });
});

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------

describe("Service type filtering", () => {
  it("filtering by a service type updates the leads table", async () => {
    await navigateToDashboard();

    const totalBefore = await page.$eval(
      ".pagination",
      (el) => el.textContent
    );

    await page.select("#service-filter", "pick-up");

    await page.waitForFunction(
      (prev: string | null) =>
        document.querySelector(".pagination")?.textContent !== prev,
      {},
      totalBefore
    );

    const rows = await page.$$("table tbody tr");
    for (const row of rows) {
      const tags = await row.$$eval(".tag", (els) =>
        els.map((el) => el.textContent)
      );
      expect(tags).toContain("pick-up");
    }
  });

  it("selecting 'All services' removes the filter", async () => {
    await navigateToDashboard();

    const unfilteredText = await page.$eval(
      ".pagination",
      (el) => el.textContent
    );

    await page.select("#service-filter", "delivery");
    await new Promise((r) => setTimeout(r, 1000));

    await page.select("#service-filter", "");
    await new Promise((r) => setTimeout(r, 1000));

    const restoredText = await page.$eval(
      ".pagination",
      (el) => el.textContent
    );
    expect(restoredText).toBe(unfilteredText);
  });
});
