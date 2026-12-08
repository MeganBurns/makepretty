// The status line under the editor: a polite live region for results and problems. Non-blocking,
// text only (textContent), and it never quotes the user's query.
export interface StatusRange {
  readonly from: number;
  readonly to: number;
}

export interface Status {
  show(message: string, options?: { error?: boolean; range?: StatusRange | undefined }): void;
  clear(): void;
}

export function createStatus(onShowWhere: (range: StatusRange) => void): Status {
  const text = document.getElementById('status');
  const where = document.getElementById('status-where');
  const dismiss = document.getElementById('status-dismiss');
  let range: StatusRange | undefined;

  const clear = (): void => {
    if (!text) return;
    text.textContent = '';
    text.classList.remove('status-error');
    range = undefined;
    if (where) where.hidden = true;
    if (dismiss) dismiss.hidden = true;
  };

  where?.addEventListener('click', () => {
    if (range) onShowWhere(range);
  });
  dismiss?.addEventListener('click', () => {
    clear();
    document.querySelector<HTMLElement>('.cm-content')?.focus();
  });

  return {
    show(message, options = {}) {
      if (!text) return;
      text.textContent = message;
      text.classList.toggle('status-error', options.error === true);
      range = options.range;
      if (where) where.hidden = range === undefined;
      if (dismiss) dismiss.hidden = false;
    },
    clear,
  };
}
