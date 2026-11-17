// Since the two-lane list (commit 81f1ee0c, mockup D) the list's secondary buttons are hidden and
// reached through visible doors: a "New bot" button in the top row, and the three dots, whose menu
// presses the old hidden button. Tests go through the same doors a person uses.

// Opens the New bot sheet through the visible top-row button.
export async function openNewBot(page) {
  await page.locator('.fleet-new-bot:visible').first().click();
}

// Opens the three-dots menu of the list that is showing and presses the entry with this label.
export async function chooseFromListMenu(page, label) {
  await page.locator('.fleet-more:visible').first().click();
  await page.locator('.fleet-menu .fm-item').filter({ hasText: label }).first().click();
}
