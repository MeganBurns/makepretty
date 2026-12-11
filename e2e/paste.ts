// Shared by every spec that pastes: fires a script-made paste event on the editor.
import type { Locator, Page } from '@playwright/test';

export interface Pasted {
  /** Clipboard flavours, by type: `{ 'text/plain': '…' }`. */
  readonly flavours?: Readonly<Record<string, string>>;
  /** A file claiming to be a PNG: `size` zero bytes, or that many letters. */
  readonly file?: { readonly size: number; readonly binary: boolean };
}

export async function firePaste(target: Locator, pasted: Pasted): Promise<void> {
  await target.evaluate((el, { flavours = {}, file }) => {
    const data = new DataTransfer();
    for (const [type, value] of Object.entries(flavours)) data.setData(type, value);
    if (file) {
      const body = file.binary ? new Uint8Array(file.size) : 'x'.repeat(file.size);
      data.items.add(new File([body], 'image.png', { type: 'image/png' }));
    }
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    // Set by hand: Firefox ignores the constructor's `clipboardData` option.
    Object.defineProperty(event, 'clipboardData', { value: data });
    el.dispatchEvent(event);
  }, pasted);
}

/** Replaces the editor text with a plain-text paste (as a user would). */
export async function pasteText(page: Page, text: string): Promise<void> {
  const content = page.locator('.cm-content');
  await content.click();
  await page.keyboard.press('ControlOrMeta+A');
  await firePaste(content, { flavours: { 'text/plain': text } });
}
