/** Only in-app paths are followed (the server's links look like /tasks?task=… or /customers/…). */
export function inAppLink(link: string | null): string | null {
  // "//host" is a link to another site, so a single leading slash is required.
  return link && !link.startsWith("//") && /^\/[\w\-/]*(\?[\w=&-]*)?$/.test(link) ? link : null;
}
