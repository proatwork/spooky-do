/**
 * Full-page navigation to another site or to a server route, such as a provider's sign-in page.
 * One seam, so tests can mock it: jsdom's `location.assign` can't be spied on.
 */
export function goTo(url: string): void {
  window.location.assign(url);
}
