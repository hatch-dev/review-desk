// Promotion detail (comments, captions) and public share links.
import { test, expect, expectCleanBrowser } from "./fixtures.mjs";

test.describe("Promotion detail", () => {
  test("rich-text comment: add with bold, see it in Feedback + widget, then delete", async ({ page, loginAs, monitor }) => {
    const marker = `E2E ${Date.now()}`;
    await loginAs("client");
    await page.goto("promotions/1-ai-workflow-launch");
    await expect(page.getByRole("heading", { name: "AI Workflow Launch" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Promotion Preview" })).toBeVisible();

    const editor = page.locator(".detail-aside .rich-comment-surface");
    // empty submit is blocked and focuses the editor (contentEditable can't use `required`)
    await page.getByRole("button", { name: "Add Comment" }).click();
    await expect(editor).toBeFocused();

    // REGRESSION: clicking the box must focus the editor (it used to jump to the Bold button)
    await editor.click();
    await expect(editor).toBeFocused();
    await page.keyboard.type(`${marker} make the logo `);
    await page.getByRole("button", { name: "Bold (Ctrl+B)" }).click();
    await page.keyboard.type("bigger");
    await page.getByRole("button", { name: "Add Comment" }).click();

    const comment = page.locator("#comments .comment", { hasText: marker });
    await expect(comment).toHaveCount(1);
    await expect(comment.locator(".rich-comment-content strong")).toHaveText("bigger");
    await expect(editor).toHaveText("");

    // feedback widget shows a plain-text preview (no raw HTML tags)
    await page.locator(".feedback-fab").click();
    const preview = page.locator(".feedback-popup .comment-preview", { hasText: marker }).first();
    await expect(preview).toBeVisible();
    await expect(preview).not.toContainText("<strong>");
    await page.locator(".feedback-popup-close").click();

    await comment.locator(".btn.danger").click();
    await page.getByRole("button", { name: "Yes, delete it" }).click();
    await expect(page.locator("#comments .comment", { hasText: marker })).toHaveCount(0);
    expectCleanBrowser(monitor);
  });

  test("admin sees the caption platform picker and Creative Options", async ({ page, loginAs, monitor }) => {
    await loginAs("admin");
    await page.goto("promotions/1-ai-workflow-launch");
    const picker = page.locator(".caption-platform-picker");
    await expect(picker).toBeVisible();
    for (const p of ["LinkedIn", "Facebook", "Instagram", "X (Twitter)"]) {
      await expect(picker.getByRole("button", { name: p })).toBeVisible();
    }
    await picker.getByRole("button", { name: "Facebook" }).click();
    await expect(picker.getByRole("button", { name: "Facebook" })).toHaveClass(/active/);
    await expect(page.getByRole("heading", { name: "Creative Options" })).toBeVisible();
    await expect(page.locator(".version-item").first()).toBeVisible();
    expectCleanBrowser(monitor);
  });
});

test.describe("Share links", () => {
  test("create a public campaign link, open it logged-out, then revoke it", async ({ page, loginAs, browser, monitor }) => {
    await loginAs("admin");
    await page.goto("campaigns/1-q2-product-launch");
    await page.locator(".page-head").getByRole("button", { name: "Share" }).click();

    const modal = page.locator(".modal.share-modal");
    await expect(modal).toBeVisible();
    await modal.getByRole("button", { name: "Create public link" }).click();
    const linkInput = modal.locator(".share-link-row input").first();
    await expect(linkInput).toHaveValue(/\/review-desk\/share\/campaign\/[0-9a-f]{48}$/);
    const publicUrl = await linkInput.inputValue();
    await expect(modal.locator(".share-link-row").first().getByRole("button", { name: /Copy/ })).toBeVisible();

    // open in a fresh, logged-out browser context
    const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guestPage = await guest.newPage();
    await guestPage.goto(publicUrl.replace(/^https?:\/\/[^/]+/, "http://localhost:5180"));
    await expect(guestPage.getByRole("heading", { name: "Q2 Product Launch" })).toBeVisible();
    await expect(guestPage.getByText("AI Workflow Launch").first()).toBeVisible();

    // revoke → the same URL stops working
    await modal.getByRole("button", { name: "Revoke" }).click();
    await expect(modal.getByRole("button", { name: "Create public link" })).toBeVisible();
    await guestPage.reload();
    await expect(guestPage.getByText(/invalid, expired, or has been turned off/)).toBeVisible();
    await guest.close();
    expectCleanBrowser(monitor);
  });
});
