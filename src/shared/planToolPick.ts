// Plan mode (Claude Code) has no deferred tool loading: every tool goes with every request, so a short "what's the
// weather?" carried ~60 tool descriptions. The everyday tools always go; a rarely used one goes only when the request (or
// the last few things said) hints at it. Pure, unit-tested; no model call.

/** The words that call for each rarely used tool (generous: a missing tool costs more than a few extra words). */
export const RARE_TOOL_HINTS: Record<string, RegExp> = {
  routine: /\b(routine|daily brief|morning brief|every (morning|day|night|evening))\b/i,
  automation: /\b(every|each) (day|morning|night|evening|week|weekday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|hour)\b|\bautomat|\bschedul|\bshut ?down|\brestart\b|\b(put|send) (my |the )?mac to sleep|\bsleep (my|the) mac\b|\bat \d{1,2}(:\d\d)?\s*(am|pm)?\b.*\b(every|daily)\b/i,
  plan_week: /\bplan (my|the|this|next) week\b|\bblock (out )?time\b|\btime ?block/i,
  tidy_desktop: /\b(desktop|tidy|declutter|clean ?up)\b/i,
  mac_tuneup: /\b(slow|sluggish|lag\w*|tune ?up|speed (it |my mac |my computer |things )?up|faster|optimi[sz]\w*|performance|perform better|cache|disk space|storage|free up|fan|overheat|hot|memory|ram|cpu|processor|force quit|frozen|freez\w*|beach ?ball|clean (up )?my (mac|computer))\b/i,
  mail_triage: /\b(mail|inbox|e-?mails?)\b/i,
  mail_draft: /\b(mail|e-?mail|reply|draft|write (to|back))\b/i,
  use_tool_server: /\b(connection|connector|notion|linear|github|slack|asana|jira|trello|figma|server|mcp)\b/i,
  files_library: /\b(files?|documents?|resume|résumé|cv|pdfs?|attach|library)\b/i,
  find_files: /\b(files?|documents?|folder|pdfs?|where (is|did i put)|find (my|the|a))\b/i,
  set_personality: /\b(personality|be (more|less)|talk like|sound like|voice|character|sparky|terminal|whisper|call me|tone)\b/i,
  ask_input: /\b(canvas|api key|set ?up|connect|sign in|address)\b/i,
  capabilities: /\b(what can you do|what do you do|help me with|how do i use you|permissions?)\b/i,
  read_clipboard: /\b(clipboard|copied|i just copied|paste|this text)\b/i,
  world_clock: /\b(time (is it )?in|what time|clock|time ?zone)\b/i,
  battery: /\b(battery|charg|power)\b/i,
  coding_agents: /\b(claude code|codex|cursor|copilot|coding|session|my agents?)\b/i,
  menu_command: /\b(menu|command|in (the |this )?app|click (on )?the|press the)\b/i,
  arrange_windows: /\b(windows?|arrange|side by side|split screen|layout|tile|maximi[sz]e|left half|right half)\b/i,
  clipboard_history: /\b(clipboard|copied (earlier|before)|what did i copy)\b/i,
  notifications: /\b(notifications?|missed|banners?|alerts?)\b/i,
  contacts: /\b(contacts?|phone (number)?|number for|email (address )?(of|for)|address (of|for)|birthday)\b/i,
  notes: /\bnotes?\b/i,
  shortcuts: /\bshortcuts?\b/i,
  pin_widget: /\b(widgets?|pin|dashboard|tile)\b/i,
  save_link: /\b(link|bookmark|save (this|that) (page|site|article)|url)\b/i,
  skills: /\bskills?\b/i,
  build_prompt: /\b(prompt|landing page|website|web ?site|app|build (me|a|an))\b/i,
  scripture: /\b(scriptures?|verses?|book of mormon|nephi|alma|mosiah|ether|moroni|bible|gospel|psalms?|isaiah|proverbs|genesis|corinthians|d&c|doctrine and covenants)\b/i,
  spreadsheet: /\b(spreadsheet|excel|sheets?|csv|cells?|columns?|rows?|xlsx)\b/i,
  fill_form: /\b(form|fill (in|out)|application|apply)\b/i,
  teleprompter: /\b(tele ?prompter|prompter|autocue|cue cards?)\b/i,
  ai_account: /\b(accounts?|work (?:chatgpt|claude|gemini)|other (?:chatgpt|claude)|email|@|\.org|\.com|\.edu)\b/i,
  vault: /\b(vault|passport|social security|ssn|driver'?s licen[cs]e|tax id|itin|ein|id numbers?)\b/i,
  read_selection: /\b(this|selected|selection|highlighted|reword|rephrase|rewrite|professional|grammar|shorten|translate|improve|polish)\b/i,
  via_connected_ai: /\b(google (calendar|drive|docs|sheets)|gmail|notion|slack|asana|linear|g ?drive)\b/i,
}

/**
 * Which tools go with a plan-mode request: everything that isn't rare, plus each rare one whose words appear in the
 * request or the last few lines said (a follow-up like "and add bread too" after a notes request keeps Notes).
 */
export function pickPlanTools<T extends { name: string }>(tools: T[], rare: Set<string>, recent: string[]): T[] {
  const text = recent.join('\n')
  return tools.filter((t) => !rare.has(t.name) || (RARE_TOOL_HINTS[t.name] ?? /$^/).test(text))
}
