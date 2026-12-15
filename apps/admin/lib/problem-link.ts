/** Link from a preflight/check problem to the page designer, with the block selected and shown. */
export const problemHref = (issueId: string, page: number, block?: string | null) => `/issues/${issueId}/pages/${page}${block ? `?block=${encodeURIComponent(block)}` : ''}`;
