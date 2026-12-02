// Text shown without Markdown (the caption while Watson speaks, the pill's notes, notifications) never shows a raw
// address: a [title](url) shows its title, a bare https://… shows the site's name. A long YouTube link once filled the
// notch while Watson read the answer. Formatting marks (**bold**, `code`) are dropped too.

export function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^(www|m)\./, '')
  } catch {
    return url.replace(/^https?:\/\//, '').split(/[/?#]/)[0]
  }
}

export function readable(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label: string, href: string) => (/^https?:\/\//.test(label.trim()) ? siteName(href) : label))
    .replace(/<?(https?:\/\/[^\s>)\]]+)>?/g, (_, href: string) => siteName(href.replace(/[.,;:!?]+$/, '')))
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
}
