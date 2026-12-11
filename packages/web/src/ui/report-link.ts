// "Report a problem": adds the browser to the prefilled issue text. Only the browser's own
// description goes in, never the search or the page URL (which may hold a share link).
const BROWSER_PLACEHOLDER = 'Browser: (please fill in)';
const MAX_BROWSER_CHARS = 300;

export function withBrowser(href: string, userAgent: string): string {
  const url = new URL(href);
  const body = url.searchParams.get('body') ?? '';
  url.searchParams.set(
    'body',
    body.replace(BROWSER_PLACEHOLDER, () => `Browser: ${userAgent.slice(0, MAX_BROWSER_CHARS)}`),
  );
  return url.href;
}

export function setupReportLink(link: HTMLElement | null): void {
  if (link instanceof HTMLAnchorElement) link.href = withBrowser(link.href, navigator.userAgent);
}
