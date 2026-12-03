// How you use each AI (pure, unit-tested, no model call): the themes of what you asked it (Watson's hand-offs, its own
// chat titles, your coding sessions) and the role they add up to ("Coder", "Tutor", "Researcher"…). Shown on its desk
// and computer; Watson reads the roles when you ask for something without naming an AI.

export type ThemeId = 'code' | 'writing' | 'research' | 'study' | 'design' | 'marketing' | 'business' | 'data' | 'personal'

export type Theme = { id: ThemeId; label: string; role: string; icon: string; color: string; words: RegExp }

/** One table: a theme's words, the role it stands for, and how it's drawn (an emoji icon, a chart colour). */
export const THEMES: Theme[] = [
  {
    id: 'code',
    label: 'Code',
    role: 'Coder',
    icon: '💻',
    color: '#64d2ff',
    words: /\b(code|coding|bug|debug|error|function|repo|git|commit|deploy|api|typescript|javascript|python|swift|react|css|html|sql|database|refactor|compile|build|test|script|terminal|xcode|electron|npm|app\b|crash|stack ?trace|pull request|pr\b)/i,
  },
  {
    id: 'writing',
    label: 'Writing',
    role: 'Writer',
    icon: '✍️',
    color: '#ffd60a',
    words: /\b(write|writing|essay|draft|rewrite|reword|proofread|edit (my|this)|blog|letter|cover letter|story|poem|caption|email to|reply to|tone|paragraph|summar(y|ize|ise))/i,
  },
  {
    id: 'research',
    label: 'Research',
    role: 'Researcher',
    icon: '🔎',
    color: '#5e5ce6',
    words: /\b(research|look up|find out|sources?|compare|comparison|versus|vs\.?|what is|what are|who is|why (do|does|is)|how (do|does)|latest|news|review of|best \w+ for|pros and cons|deals?)\b/i,
  },
  {
    id: 'study',
    label: 'Learning',
    role: 'Tutor',
    icon: '🎓',
    color: '#30d158',
    words: /\b(homework|assignment|study|exam|quiz|test prep|class|lecture|course|learn|practice|explain|teach|math|calculus|algebra|physics|chemistry|biology|history|grammar|translate|spanish|portuguese|french|flashcards?|problem \d|section \d|chapter)\b/i,
  },
  {
    id: 'design',
    label: 'Design',
    role: 'Designer',
    icon: '🎨',
    color: '#ff375f',
    words: /\b(design|logo|ui\b|ux\b|layout|mockup|wireframe|figma|colou?r palette|font|typography|icon|illustration|image|picture|poster|slides?|landing page|website look|brand look)\b/i,
  },
  {
    id: 'marketing',
    label: 'Marketing',
    role: 'Marketing Manager',
    icon: '📣',
    color: '#ff9f0a',
    words: /\b(marketing|ads?\b|campaign|seo|social media|instagram|tiktok|linkedin post|youtube|newsletter|audience|brand|launch|promo|copywriting|headline|hashtags?|engagement)\b/i,
  },
  {
    id: 'business',
    label: 'Business',
    role: 'Strategist',
    icon: '📈',
    color: '#bf5af2',
    words: /\b(strategy|business|pitch|investor|revenue|pricing|budget|forecast|okrs?|startup|company|team|hire|hiring|meeting notes|agenda|proposal|contract|client|customers?|sales|plan for (the|my) (company|team))\b/i,
  },
  {
    id: 'data',
    label: 'Data',
    role: 'Analyst',
    icon: '📊',
    color: '#0a84ff',
    words: /\b(data|spreadsheet|excel|sheets?\b|chart|graph|analy[sz]e|analysis|numbers|csv|statistics|stats|metrics|dashboard|formula|pivot)\b/i,
  },
  {
    id: 'personal',
    label: 'Everyday',
    role: 'Personal Assistant',
    icon: '🧭',
    color: '#8e8e93',
    words: /\b(recipe|cook|dinner|travel|trip|flight|hotel|vacation|health|workout|exercise|diet|gift|birthday|shopping|buy|movie|book to read|plan my (day|week|weekend)|schedule|remind|errand|apartment|car)\b/i,
  },
]

export type Sample = { text: string; weight?: number; theme?: ThemeId }
export type RoleProfile = { role: string; icon: string; themes: { id: ThemeId; label: string; color: string; share: number }[]; samples: number }
/** A role with the AI's latest chats (its desk and computer show both). */
export type AgentRole = RoleProfile & {
  recent: string[]
  /** Where its use comes from (last 30 days): coding sessions (Claude Code, Codex…), chats seen in its app, requests via Watson. */
  sources?: { coding: number; chats: number; watson: number }
}

/** The themes one request touches (a request can be both code and writing); none = it doesn't count. */
export function themesOf(text: string): ThemeId[] {
  return THEMES.filter((t) => t.words.test(text)).map((t) => t.id)
}

/**
 * The role an AI plays for you from what you asked it. Needs at least 3 requests that say something; a spread with no
 * clear lead (under 34%) is an "All-rounder". Themes come back as shares (0–1), biggest first.
 */
export function roleOf(samples: Sample[]): RoleProfile | null {
  const score = new Map<ThemeId, number>()
  let counted = 0
  for (const s of samples) {
    const ids = s.theme ? [s.theme] : themesOf(s.text)
    if (!ids.length) continue
    // A month of coding sessions comes as one weighted sample: it counts as that many uses.
    counted += s.weight ?? 1
    const w = (s.weight ?? 1) / ids.length
    for (const id of ids) score.set(id, (score.get(id) ?? 0) + w)
  }
  if (counted < 3) return null
  const total = [...score.values()].reduce((a, b) => a + b, 0)
  const themes = [...score.entries()]
    .map(([id, v]) => {
      const t = THEMES.find((x) => x.id === id)!
      return { id, label: t.label, color: t.color, share: v / total }
    })
    .sort((a, b) => b.share - a.share)
  const top = THEMES.find((t) => t.id === themes[0].id)!
  const clear = themes[0].share >= 0.34
  return { role: clear ? top.role : 'All-rounder', icon: clear ? top.icon : '✨', themes, samples: counted }
}

/** Shares under 6% go into "Other", at most five slices plus it (for the pie). */
export function pieSlices(p: RoleProfile): { label: string; color: string; share: number }[] {
  const big = p.themes.filter((t) => t.share >= 0.06).slice(0, 5)
  const rest = 1 - big.reduce((a, t) => a + t.share, 0)
  return [...big.map((t) => ({ label: t.label, color: t.color, share: t.share })), ...(rest > 0.005 ? [{ label: 'Other', color: '#48484a', share: rest }] : [])]
}

/** One line for Watson's turn note: "How the user uses their AIs: Claude = Coder (code, writing); ChatGPT = Tutor (learning)". */
export function rolesLine(profiles: { name: string; p: RoleProfile }[]): string {
  const parts = profiles
    .filter((x) => x.p.samples >= 3)
    .map((x) => `${x.name} = ${x.p.role} (${x.p.themes.slice(0, 2).map((t) => t.label.toLowerCase()).join(', ')})`)
  return parts.length >= 2 ? `How the user uses their AIs (pick by this when they don't name one): ${parts.join('; ')}.` : ''
}
