import { FrameLocator, Locator, Page, expect } from "@playwright/test";
import { step } from "allure-js-commons";

export class LoginPage {
  readonly page: Page;

  loginRegisterLink: Locator;
  accountInput: Locator;
  passwordInput: Locator;
  loginButton: Locator;
  errorMessage: Locator;
  fingerprintFrame: FrameLocator;

  constructor(page: Page) {
    this.page = page;

    // Navigation
    this.loginRegisterLink = page.getByText("LOGIN / REGISTER");

    // Form inputs
    this.accountInput = page.getByRole("textbox", { name: "Account" });
    this.passwordInput = page.getByRole("textbox", { name: "Password" });

    // Buttons
    this.loginButton = page.locator("#loginButton");

    // Error message
    this.errorMessage = page.locator(
      '[class*="message"][style*="visibility: visible"]',
    );

    // Fingerprint / device confirmation popup
    this.fingerprintFrame = page.frameLocator("iframe.cboxIframe");
  }

  async openLoginRegister() {
    await this.loginRegisterLink.click();
  }

  // fill() puts the typed value in the step name, which Allure and the HTML
  // report publish. evaluate() does not report its arguments.
  private async fillSecret(label: string, field: Locator, value: string) {
    await step(`Fill "${label}"`, async () => {
      await expect(field).toBeEditable();
      await field.evaluate((input: HTMLInputElement, text) => {
        // Native setter + events, so the page's scripts see the change
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        input.focus();
        setter.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, value);
    });
  }

  /**
   * Full sign-in flow shared by every auth-setup file. The username is the
   * same for normal and admin; the password decides which role you land as.
   */
  async signIn(
    baseUrl: string,
    username: string,
    password: string,
    landingUrl: string | RegExp,
    fingerprintUser: string,
  ) {
    await step("Sign in", async () => {
      await this.page.goto(baseUrl);
      await this.openLoginRegister();
      await this.login(username, password);
      await this.expectLoggedInUrl(landingUrl);
      await this.selectFingerprintTestUser(fingerprintUser);
    });
  }

  async login(account: string, password: string) {
    await this.fillSecret("Account", this.accountInput, account);
    await this.fillSecret("Password", this.passwordInput, password);
    await this.loginButton.click();
  }

  async expectLoggedInUrl(url: string | RegExp) {
    await expect(this.page).toHaveURL(url);
  }

  async selectFingerprintTestUser(name: string) {
    const popup = this.page.locator("iframe.cboxIframe");
    const user = this.fingerprintFrame.getByText(name, { exact: true });

    await user.waitFor({ state: "visible" });

    // Match on the response body instead of URL/postData; it's the one
    // thing we know is right: {"shortName":"TU", ...}
    const saved = this.page
      .waitForResponse(
        async (r) => {
          if (r.request().method() !== "POST") return false;
          try {
            return (await r.json())?.userId != null;
          } catch {
            return false;
          }
        },
        { timeout: 10_000 },
      )
      .catch(() => null);

    await user.click();
    await saved; // server has stored the choice (or we fall through safely)

    await expect(popup).toHaveCount(0);        // popup closed
    await this.page.waitForLoadState("load");  // reload finished
  }

  /**
   * The "Welcome to PartsCheck" select-user popup can reappear on any page load
   * after sign-in, and its #cboxOverlay blocks every click. Registers a handler
   * that picks the fingerprint test user whenever the popup shows up.
   */
  async autoSelectFingerprintUser(name: string) {
     await this.page.addLocatorHandler(
      this.page.locator("iframe.cboxIframe"),
      async () => {
        await step(`Welcome popup shown - select user "${name}"`, async () => {
          await this.selectFingerprintTestUser(name);
        });
      },
    );
  }

  async expectLoginErrorVisible() {
    await expect(this.errorMessage).toBeVisible();
    await expect(this.errorMessage).toContainText(
      "Username or password Incorrect",
    );
  }

  async signOut() {
    const logoutLink = this.page.locator("a[href*='action=logout']");
    await expect(logoutLink).toBeVisible();
    await logoutLink.click();
  }
}