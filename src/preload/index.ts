import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { WatsonAPI } from '@shared/types'

const api: WatsonAPI = {
  onState: (cb) => {
    const h = (_: unknown, s: Parameters<typeof cb>[0]) => cb(s)
    ipcRenderer.on('state', h)
    return () => ipcRenderer.removeListener('state', h)
  },
  getState: () => ipcRenderer.invoke('ui:getState'),
  onLevel: (cb) => {
    const h = (_: unknown, v: number) => cb(v)
    ipcRenderer.on('level', h)
    return () => ipcRenderer.removeListener('level', h)
  },
  onBands: (cb) => {
    const h = (_: unknown, v: number[]) => cb(v)
    ipcRenderer.on('bands', h)
    return () => ipcRenderer.removeListener('bands', h)
  },
  onSpeakLevel: (cb) => {
    const h = (_: unknown, v: number) => cb(v)
    ipcRenderer.on('speak:level', h)
    return () => ipcRenderer.removeListener('speak:level', h)
  },
  onRecordLevel: (cb) => {
    const h = (_: unknown, v: number) => cb(v)
    ipcRenderer.on('record:level', h)
    return () => ipcRenderer.removeListener('record:level', h)
  },
  setInteractive: (v) => ipcRenderer.send('ui:interactive', v),
  focus: () => ipcRenderer.send('ui:focus'),
  toggleListen: () => ipcRenderer.send('ui:toggleListen'),
  talkLive: (draft?: string) => ipcRenderer.send('ui:talkLive', draft ?? ''),
  liveButton: () => ipcRenderer.send('ui:liveButton'),
  callPick: (what, id) => ipcRenderer.send('callPick', what, id),
  pillMenu: () => ipcRenderer.send('pill:menu'),
  openVideo: (id) => ipcRenderer.send('video:open', String(id)),
  pickPlace: (id, index) => ipcRenderer.send('place:pick', String(id), Number(index)),
  replyToAgent: (agentId: string, text: string, newChat?: boolean, chatTitle?: string) => ipcRenderer.send('agent:reply', agentId, text, newChat === true, chatTitle),
  agentChats: (agentId: string) => ipcRenderer.invoke('agent:chats', agentId),
  openAgent: (agentId: string) => ipcRenderer.send('agent:open', agentId),
  deskSite: (deskId: string) => ipcRenderer.invoke('desk:site', deskId),
  deskShow: (deskId: string, rect: { x: number; y: number; width: number; height: number }) => ipcRenderer.send('desk:show', deskId, rect),
  deskPlace: (rect: { x: number; y: number; width: number; height: number }) => ipcRenderer.send('desk:place', rect),
  deskHide: () => ipcRenderer.send('desk:hide'),
  deskBack: () => ipcRenderer.send('desk:back'),
  deskReload: () => ipcRenderer.send('desk:reload'),
  deskFrame: (deskId: string) => ipcRenderer.invoke('desk:frame', deskId),
  deskLaunch: (deskId: string) => ipcRenderer.send('desk:launch', deskId),
  onDeskPage: (fn: (s: { desk: string; loading: boolean; failed?: boolean; canBack?: boolean; shown: boolean }) => void) => {
    const h = (_e: unknown, s: { desk: string; loading: boolean; failed?: boolean; canBack?: boolean; shown: boolean }) => fn(s)
    ipcRenderer.on('desk:page', h)
    return () => ipcRenderer.removeListener('desk:page', h)
  },
  onDeskEscape: (fn: () => void) => {
    const h = () => fn()
    ipcRenderer.on('desk:escape', h)
    return () => ipcRenderer.removeListener('desk:escape', h)
  },
  /** The panel's ×: puts a waiting card away in the pill, else closes. */
  close: () => ipcRenderer.send('ui:close'),
  minimize: () => ipcRenderer.send('ui:minimize'),
  stopTalking: () => ipcRenderer.send('ui:stopTalking'),
  /** An AI's Connectors page (only the known ones open). */
  openConnect: (url: string) => ipcRenderer.send('connect:open', url),
  /** Setup: hear a voice character's sample. */
  previewCharacter: (character: string) => ipcRenderer.send('setup:preview', character),
  spotifyStatus: () => ipcRenderer.invoke('spotify:status'),
  spotifyConnect: () => ipcRenderer.invoke('spotify:connect'),
  spotifyOverride: (clientId: string) => ipcRenderer.invoke('spotify:override', clientId),
  spotifyDisconnect: () => ipcRenderer.invoke('spotify:disconnect'),
  todayReminders: (list?: string) => ipcRenderer.invoke('today:reminders', list),
  todayCalendars: () => ipcRenderer.invoke('today:calendars'),
  appIcon: (name: string) => ipcRenderer.invoke('app:icon', name),
  alerts: () => ipcRenderer.invoke('alerts:get'),
  alertIcon: (id: string) => ipcRenderer.invoke('alerts:icon', id),
  openAlert: (key: string) => ipcRenderer.send('alerts:open', key),
  dismissAlert: (key: string) => ipcRenderer.send('alerts:dismiss', key),
  hideAlert: () => ipcRenderer.send('alert:hide'),
  noteSeen: (ids) => ipcRenderer.send('note:seen', ids),
  alertDone: (key: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('alerts:done', key),
  muteAlerts: (id: string, muted: boolean) => ipcRenderer.send('alerts:mute', id, muted),
  todayEvents: (days) => ipcRenderer.invoke('today:events', days),
  updateEvent: (e, change) => ipcRenderer.invoke('today:updateEvent', e, change),
  deleteEvent: (e, span) => ipcRenderer.invoke('today:deleteEvent', e, span),
  calendarList: () => ipcRenderer.invoke('today:calendarList'),
  notesRecent: () => ipcRenderer.invoke('notes:recent'),
  noteAppend: (id, text) => ipcRenderer.invoke('notes:append', id, text),
  noteSave: (id, text) => ipcRenderer.invoke('notes:save', id, text),
  noteShow: (id) => ipcRenderer.send('notes:show', id),
  searchEverything: (query) => ipcRenderer.invoke('search:run', query),
  openSearchHit: (ref) => ipcRenderer.send('search:open', ref),
  agentRoles: () => ipcRenderer.invoke('agents:roles'),
  teamGet: () => ipcRenderer.invoke('team:get'),
  teamUse: (id: string, on: boolean) => ipcRenderer.invoke('team:use', id, on),
  teamShow: (id: string, on: boolean) => ipcRenderer.invoke('team:show', id, on),
  addEventAt: (title, start, end) => ipcRenderer.invoke('today:addEvent', title, start, end),
  todayHints: () => ipcRenderer.invoke('today:hints'),
  addCalendarFeed: (url: string, name?: string) => ipcRenderer.invoke('today:addFeed', url, name),
  removeCalendarFeed: (id: string) => ipcRenderer.invoke('today:removeFeed', id),
  renameCalendarFeed: (id: string, name: string, color?: string) => ipcRenderer.invoke('today:renameFeed', id, name, color),
  todayPeople: (names: string[]) => ipcRenderer.invoke('today:people', names),
  findPeople: (q: string) => ipcRenderer.invoke('today:findPeople', q),
  autoPeople: (sort: 'top' | 'recent', fresh = false) => ipcRenderer.invoke('today:autoPeople', sort, fresh),
  openPerson: (who: { id?: string; name?: string }) => ipcRenderer.invoke('today:openPerson', who),
  todayOpen: (which: 'google' | 'outlook' | 'icloud' | 'accounts' | 'fullDisk' | 'focus') => ipcRenderer.send('today:open', which),
  completeReminder: (title: string, id?: string) => ipcRenderer.invoke('today:complete', title, id),
  /** The last reminder due today was ticked off on Today: a little cheer (if surprises are on). */
  allDone: () => ipcRenderer.send('delight:allDone'),
  addTodayReminder: (title: string, list?: string, due?: string) => ipcRenderer.invoke('today:addReminder', title, list, due),
  setReminderDue: (id: string, due: string | null) => ipcRenderer.invoke('today:setReminderDue', id, due),
  refreshFocus: () => ipcRenderer.send('focus:refresh'),
  answerAsk: (id, value) => ipcRenderer.send('ask:answer', id, value),
  answerAgentAsk: (id, hash, answer) => ipcRenderer.send('agentAsk:answer', id, hash, answer),
  showAsk: (id) => ipcRenderer.send('agentAsk:show', id),
  files: {
    list: () => ipcRenderer.invoke('files:list'),
    onChange: (cb) => {
      const h = () => cb()
      ipcRenderer.on('files:changed', h)
      return () => ipcRenderer.removeListener('files:changed', h)
    },
    add: (paths, category) => ipcRenderer.invoke('files:add', paths, category ?? ''),
    pick: (category) => ipcRenderer.invoke('files:pick', category ?? ''),
    pathFor: (file) => webUtils.getPathForFile(file),
    remove: (id) => ipcRenderer.invoke('files:remove', id),
    setCategory: (id, category) => ipcRenderer.invoke('files:setCategory', id, category),
    categories: (edit) => ipcRenderer.invoke('files:categories', edit),
    relink: (id, path) => ipcRenderer.invoke('files:relink', id, path),
    open: (id) => ipcRenderer.send('files:open', id),
    reveal: (id) => ipcRenderer.send('files:reveal', id),
    thumb: (id) => ipcRenderer.invoke('files:thumb', id),
    sendTo: (id, agentId, note) => ipcRenderer.send('files:sendTo', id, agentId, note),
  },
  pickChat: (jobId: string, index: number) => ipcRenderer.send('agent:pickChat', jobId, index),
  startRecording: (kind: 'lecture' | 'call' | 'meeting', title?: string) => ipcRenderer.send('recording:start', kind, title),
  askRecording: (title?: string, room?: 'lecture' | 'meeting') => ipcRenderer.send('recording:ask', title, room),
  finishRecording: () => ipcRenderer.send('recording:finish'),
  summarizeRecording: (id: string, style: string, place: string, agentId: string) => ipcRenderer.send('recording:summarize', id, style, place, agentId),
  openRecordingNotes: (id: string) => ipcRenderer.send('recording:open', id),
  openRecordingFile: (id: string, which: 'transcript' | 'audio') => ipcRenderer.send('recording:file', id, which),
  pauseRecording: () => ipcRenderer.send('recording:pause'),
  dropFiles: (paths) => ipcRenderer.send('drop:files', paths),
  dropData: (name: string, data: ArrayBuffer) => ipcRenderer.invoke('drop:data', name, data),
  removeDraftFile: (p) => ipcRenderer.send('draft:removeFile', p),
  shelfAdd: (paths) => ipcRenderer.send('shelf:add', paths),
  dropStarted: () => ipcRenderer.send('drop:started'),
  dropCatchOver: (x) => ipcRenderer.send('dropCatch:over', x),
  dropCatchDrop: (paths, x) => ipcRenderer.send('dropCatch:drop', paths, x),
  shelfOpen: (open) => ipcRenderer.send('shelf:open', open),
  shelfDrag: (p) => ipcRenderer.send('shelf:drag', p),
  shelfRemove: (p) => ipcRenderer.send('shelf:remove', p),
  shelfClear: () => ipcRenderer.send('shelf:clear'),
  shelfPick: (what?: string) => ipcRenderer.invoke('shelf:pick', what ?? ''),
  shelfAsk: () => ipcRenderer.send('shelf:ask'),
  albumArt: () => ipcRenderer.invoke('music:art'),
  toolbox: {
    open: (open?: boolean) => ipcRenderer.send('toolbox:open', typeof open === 'boolean' ? open : null),
    clips: () => ipcRenderer.invoke('toolbox:clips'),
    month: (year: number, month: number) => ipcRenderer.invoke('toolbox:month', year, month),
    copyClip: (id: string) => ipcRenderer.invoke('toolbox:copyClip', String(id)),
    stopJob: (jobId: string) => ipcRenderer.send('toolbox:stopJob', String(jobId)),
    startTimer: (minutes: number) => ipcRenderer.send('toolbox:timer', Number(minutes)),
  },
  prompter: {
    get: () => ipcRenderer.invoke('prompter:get'),
    setSpeed: (speed: number) => ipcRenderer.send('prompter:speed', Number(speed)),
    open: () => ipcRenderer.send('prompter:open', true),
    close: () => ipcRenderer.send('prompter:open', false),
    last: () => ipcRenderer.invoke('prompter:last'),
    start: (text: string, title?: string) => ipcRenderer.send('prompter:start', text, title ?? ''),
  },
  library: () => ipcRenderer.invoke('library:get'),
  shareSkill: (id, to) => ipcRenderer.send('skills:share', id, to),
  skillsList: () => ipcRenderer.invoke('skills:list'),
  skillBody: (id) => ipcRenderer.invoke('skills:body', id),
  saveSkill: (s) => ipcRenderer.invoke('skills:save', s),
  linkSkill: (id, agent, on) => ipcRenderer.invoke('skills:link', id, agent, on),
  useSkill: (id, agent, request) => ipcRenderer.invoke('skills:use', id, agent, request),
  draftSkill: (idea) => ipcRenderer.invoke('skills:draft', idea),
  onSkills: (cb) => {
    const h = () => cb()
    ipcRenderer.on('skills:changed', h)
    return () => ipcRenderer.removeListener('skills:changed', h)
  },
  removeSkill: (id) => ipcRenderer.send('skills:remove', id),
  openSkill: (id) => ipcRenderer.send('skills:open', id),
  openLibrary: (kind, id, what) => ipcRenderer.send('library:open', kind, id, what),
  onLibrary: (cb) => {
    const h = () => cb()
    ipcRenderer.on('library:changed', h)
    return () => ipcRenderer.removeListener('library:changed', h)
  },
  resumeRecording: () => ipcRenderer.send('recording:resume'),
  openVoiceSettings: () => ipcRenderer.send('ui:openVoiceSettings'),
  ask: (text, about) => ipcRenderer.send('ui:ask', text, about),
  deleteLibrary: (picks) => ipcRenderer.invoke('library:delete', picks),
  askFiles: (text, paths, about) => ipcRenderer.send('ui:askFiles', text, paths, about),
  captureAnswer: (id: string, yes: boolean) => ipcRenderer.send('capture:answer', id, yes),
  dictateSend: () => ipcRenderer.send('ui:dictateSend'),
  vault: {
    list: () => ipcRenderer.invoke('vault:list'),
    remove: (key: string) => ipcRenderer.send('vault:remove', key),
    reveal: (key: string) => ipcRenderer.invoke('vault:reveal', key),
    onChanged: (cb: () => void) => {
      const h = () => cb()
      ipcRenderer.on('vault:changed', h)
      return () => ipcRenderer.removeListener('vault:changed', h)
    },
  },
  lastScreenshot: () => ipcRenderer.invoke('drop:lastShot'),
  cancel: () => ipcRenderer.send('ui:cancel'),
  dismiss: () => ipcRenderer.send('ui:dismiss'),
  answerConfirm: (id, ok, hash, edited?: string) => ipcRenderer.send('ui:confirm', id, ok, hash, edited),
  editConfirm: (id, text) => ipcRenderer.send('ui:confirmEdit', id, text),
  modes: () => ipcRenderer.invoke('modes:list'),
  onModes: (cb) => {
    const h = () => cb()
    ipcRenderer.on('modes:changed', h)
    return () => ipcRenderer.removeListener('modes:changed', h)
  },
  startMode: (id) => ipcRenderer.send('modes:start', id),
  stopMode: () => ipcRenderer.send('modes:stop'),
  saveMode: (name, description) => ipcRenderer.invoke('modes:save', name, description),
  removeMode: (id) => ipcRenderer.send('modes:remove', id),
  exportMode: (id) => ipcRenderer.invoke('modes:export', id),
  exportModeText: (id) => ipcRenderer.invoke('modes:exportText', id),
  importMode: () => ipcRenderer.invoke('modes:import'),
  importModeText: (text) => ipcRenderer.invoke('modes:importText', text),
  stockRange: (symbol, range) => ipcRenderer.send('widget:stockRange', symbol, range),
  music: (app, action) => ipcRenderer.send('widget:music', app, action),
  setCapture: (mode) => ipcRenderer.send('ui:setCapture', mode),
  dictate: (text) => ipcRenderer.send('ui:dictate', text),
  takeOver: (text) => ipcRenderer.send('ui:takeOver', text),
  draftText: (text) => ipcRenderer.send('ui:draftText', text),
  openDraft: () => ipcRenderer.send('ui:openDraft'),
  setMuted: (muted) => ipcRenderer.send('ui:setMuted', muted),
  stopWatch: (id) => ipcRenderer.send('watch:stop', id),
  removeAutomation: (id) => ipcRenderer.send('automation:remove', id),
  addAutomation: (a) => ipcRenderer.invoke('automation:add', a),
  setAutomationEnabled: (id, enabled) => ipcRenderer.send('automation:enabled', id, enabled),
  saveRoutine: (r) => ipcRenderer.send('routines:save', r),
  removeRoutine: (id) => ipcRenderer.send('routines:remove', id),
  runRoutine: (id) => ipcRenderer.send('routines:run', id),
  fixHealth: (ids) => ipcRenderer.send('health:fix', ids),
  undoTidy: (id) => ipcRenderer.send('tidy:undo', id),
  addWeekPlan: (planId, ids) => ipcRenderer.send('week:add', planId, ids),
  undoWeekPlan: (planId) => ipcRenderer.send('week:undo', planId),
  submitDraft: (text, target) => ipcRenderer.send('ui:submitDraft', text, target),
  cancelDraft: () => ipcRenderer.send('ui:cancelDraft'),
  pin: (block) => ipcRenderer.send('ui:pin', block),
  onWidget: (cb) => {
    const h = (_: unknown, m: Parameters<typeof cb>[0]) => cb(m)
    ipcRenderer.on('widget', h)
    return () => ipcRenderer.removeListener('widget', h)
  },
  widgetReady: (id) => ipcRenderer.send('widget:ready', id),
  widgetSize: (id, w, h) => ipcRenderer.send('widget:size', id, w, h),
  closeWidget: (id) => ipcRenderer.send('widget:close', id),
  openSettings: () => ipcRenderer.send('ui:openSettings'),
  openExternal: (url) => ipcRenderer.send('ui:openExternal', url),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  secretStatus: () => ipcRenderer.invoke('secrets:status'),
  planStatus: () => ipcRenderer.invoke('plan:status'),
  usageDays: (n) => ipcRenderer.invoke('usage:days', n),
  planSignIn: () => ipcRenderer.invoke('plan:signIn'),
  setSecret: (name, value) => ipcRenderer.invoke('secrets:set', name, value),
  voices: () => ipcRenderer.invoke('helper:voices'),
  runningApps: () => ipcRenderer.invoke('helper:apps'),
  permissions: () => ipcRenderer.invoke('helper:permissions'),
  requestPermissions: () => ipcRenderer.invoke('helper:requestPermissions'),
  openPrivacyPane: (pane) => ipcRenderer.send('helper:openPrivacy', pane),
  testVoice: (voiceId, gender) => ipcRenderer.send('ui:testVoice', voiceId, gender),
  neuralStatus: () => ipcRenderer.invoke('tts:status'),
  onNeuralStatus: (cb) => {
    const h = (_: unknown, s: Parameters<typeof cb>[0]) => cb(s)
    ipcRenderer.on('tts:status', h)
    return () => ipcRenderer.removeListener('tts:status', h)
  },
  downloadNeural: () => ipcRenderer.send('tts:download'),
  installedApps: () => ipcRenderer.invoke('apps:installed'),
  installedAssistants: () => ipcRenderer.invoke('apps:assistants'),
  location: () => ipcRenderer.invoke('location:get'),
  dashboard: () => ipcRenderer.invoke('dash:get'),
  setDashboard: (layout) => ipcRenderer.invoke('dash:set', layout),
  dashPreview: (kind, params) => ipcRenderer.invoke('dash:preview', kind, params),
  siteIcon: (url) => ipcRenderer.invoke('site:icon', url),
  openKind: (kind) => ipcRenderer.send('dash:openKind', kind),
  onDashboard: (cb) => {
    const h = () => cb()
    ipcRenderer.on('dash:changed', h)
    return () => ipcRenderer.removeListener('dash:changed', h)
  },
  pinWidget: (kind, params) => ipcRenderer.send('dash:pin', kind, params),
  refreshWidget: (id) => ipcRenderer.invoke('dash:refresh', id),
  addWebClip: (params, size) => ipcRenderer.invoke('webclip:add', params, size),
  openWebClip: (id, select) => ipcRenderer.send('webclip:open', id, select),
  webClipInfo: () => ipcRenderer.invoke('webclip:info'),
  onWebClip: (cb) => {
    const h = () => cb()
    ipcRenderer.on('webclip:changed', h)
    return () => ipcRenderer.removeListener('webclip:changed', h)
  },
  webClipSelect: () => ipcRenderer.invoke('webclip:select'),
  webClipWhole: () => ipcRenderer.send('webclip:whole'),
  webClipBack: () => ipcRenderer.send('webclip:back'),
  webClipReload: () => ipcRenderer.send('webclip:reload'),
  webClipDone: () => ipcRenderer.send('webclip:done'),
  onWindowVisible: (cb) => {
    const h = (_: unknown, on: boolean) => cb(on)
    ipcRenderer.on('window:visible', h)
    return () => ipcRenderer.removeListener('window:visible', h)
  },
  brain: () => ipcRenderer.invoke('brain:get'),
  onBrain: (cb) => {
    const h = () => cb()
    ipcRenderer.on('brain:changed', h)
    return () => ipcRenderer.removeListener('brain:changed', h)
  },
  brainEdit: (edit) => ipcRenderer.invoke('brain:edit', edit),
  brainDigest: () => ipcRenderer.invoke('brain:digest'),
  brainForgetAll: () => ipcRenderer.invoke('brain:forgetAll'),
  brainOpenFolder: () => ipcRenderer.send('brain:openFolder'),
  brainShareNow: () => ipcRenderer.invoke('brain:shareNow'),
  openWindow: (tab) => ipcRenderer.send('ui:openWindow', tab),
  companionOpen: (from) => ipcRenderer.send('companion:open', from),
  onCompanionMotion: (cb) => {
    const h = (_e: unknown, phase: 'lift' | 'grow' | 'leave') => cb(phase)
    ipcRenderer.on('companion:motion', h)
    return () => ipcRenderer.removeListener('companion:motion', h)
  },
  companionBack: () => ipcRenderer.send('companion:back'),
  watsonPanel: () => ipcRenderer.send('watson:panel'),
  partnerToggle: (id, web) => ipcRenderer.send('partner:toggle', id, web),
  partnerOpen: (id) => ipcRenderer.send('partner:open', id),
  showAgentPost: (id, text, asked) => ipcRenderer.send('agent:post', id, text, asked),
  agentCall: (what, id) => ipcRenderer.send('agentCall', what, id),
  onAgentCallLevel: (cb) => {
    const f = (_e: unknown, l: { you: number; agent: number }) => cb(l)
    ipcRenderer.on('agentCall:level', f)
    return () => ipcRenderer.removeListener('agentCall:level', f)
  },
  draftToAgent: (id, text) => ipcRenderer.send('draft:toAgent', id, text),
  listenForAgent: (id) => ipcRenderer.send('agent:listen', id),
  warmAgent: (id) => ipcRenderer.send('agent:warm', id),
  setAgents: (list) => ipcRenderer.invoke('agents:set', list),
  openComputer: (desk) => ipcRenderer.send('desk:window', desk),
  openDesk: (desk) => ipcRenderer.send('desk:open', desk),
  openCoding: (id) => ipcRenderer.send('coding:open', id),
  homeNews: () => ipcRenderer.invoke('home:news'),
  homeHeight: (h) => ipcRenderer.send('home:height', h),
  closeHome: () => ipcRenderer.send('home:close'),
  islandMode: (mode) => ipcRenderer.send('ui:islandMode', mode),
  agentPicker: (open) => ipcRenderer.send('agents:picker', open),
  pickAgent: (id) => ipcRenderer.send('agents:pick', id),
  agentTalk: (what, arg, hash) => ipcRenderer.send('agentTalk', what, arg, hash),
  partnerAction: (what) => ipcRenderer.send('partner:action', what),
  handToPartner: (text, id) => ipcRenderer.invoke('partner:hand', text, id),
  askWatsonAboutSelection: () => ipcRenderer.send('partner:askWatson'),
  onPartnerPage: (cb) => {
    const h = (_e: unknown, v: { loading: boolean; canBack?: boolean; failed?: boolean }) => cb(v)
    ipcRenderer.on('partner:page', h)
    return () => ipcRenderer.removeListener('partner:page', h)
  },
  onPartnerMotion: (cb) => {
    const h = (_e: unknown, v: 'grow' | 'leave') => cb(v)
    ipcRenderer.on('partner:motion', h)
    return () => ipcRenderer.removeListener('partner:motion', h)
  },
  onCompanionDraft: (cb) => {
    const h = (_e: unknown, v: string) => cb(v)
    ipcRenderer.on('companion:draft', h)
    return () => ipcRenderer.removeListener('companion:draft', h)
  },
  answerSetup: (stepId, values, text) => ipcRenderer.send('setup:answer', stepId, values, text),
  startSetup: () => ipcRenderer.send('setup:start'),
  setHidden: (hidden) => ipcRenderer.send('ui:setHidden', hidden),
  onEscape: (cb) => {
    const h = () => cb()
    ipcRenderer.on('ui:escape', h)
    return () => ipcRenderer.removeListener('ui:escape', h)
  },
  getHistory: () => ipcRenderer.invoke('history:get'),
  onHistory: (cb) => {
    const h = (_: unknown, d: Parameters<typeof cb>[0]) => cb(d)
    ipcRenderer.on('history', h)
    return () => ipcRenderer.removeListener('history', h)
  },
  clearHistory: () => ipcRenderer.send('history:clear'),
  pillDrag: (phase) => ipcRenderer.send('pill:drag', phase),
  setPillShape: (shape) => ipcRenderer.send('pill:shape', shape),
  resetPillPlace: () => ipcRenderer.send('pill:reset'),
  setArranging: (on) => ipcRenderer.send('pill:arranging', on),
  cancelTimer: (id) => ipcRenderer.send('timer:cancel', id),
  stopRinging: () => ipcRenderer.send('timer:stopRinging'),
  macWidgets: () => ipcRenderer.invoke('macWidgets:get'),
  askMacWidget: (id) => ipcRenderer.invoke('macWidgets:ask', id),
  pinMacWidget: (id) => ipcRenderer.send('macWidgets:pin', id),
  homeFocus: () => ipcRenderer.invoke('home:focus'),
  homeEmerging: () => ipcRenderer.send('home:emerging'),
  homePainted: () => ipcRenderer.send('home:painted'),
  prewarmHome: () => ipcRenderer.send('home:prewarm'),
  onHomeShape: (cb: (e: { kind: 'emerge' } | { kind: 'fold'; to?: number } | { kind: 'tabWidth'; w: number } | { kind: 'attached'; on: boolean; neck: number; mode: 'tab' | 'notch' }) => void) => {
    const emerge = () => cb({ kind: 'emerge' })
    const fold = (_e: unknown, to?: number) => cb({ kind: 'fold', ...(typeof to === 'number' ? { to } : {}) })
    const attached = (_e: unknown, a: { on: boolean; neck: number; mode: 'tab' | 'notch' }) => cb({ kind: 'attached', ...a })
    ipcRenderer.on('home:emerge', emerge)
    ipcRenderer.on('home:fold', fold)
    const tabWidth = (_e: unknown, w: number) => cb({ kind: 'tabWidth', w })
    ipcRenderer.on('home:tabWidth', tabWidth)
    ipcRenderer.on('home:attached', attached)
    // Main may have told the page where it hangs before this listener was there: ask again now that it listens.
    ipcRenderer.send('home:askAttached')
    return () => {
      ipcRenderer.removeListener('home:tabWidth', tabWidth)
      ipcRenderer.removeListener('home:emerge', emerge)
      ipcRenderer.removeListener('home:fold', fold)
      ipcRenderer.removeListener('home:attached', attached)
    }
  },
  skillFrom: (idea, agent) => ipcRenderer.send('skills:from', idea, agent),
  onHomeFocus: (cb) => {
    const h = (_: unknown, f: Parameters<typeof cb>[0]) => cb(f)
    ipcRenderer.on('home:focus', h)
    return () => ipcRenderer.removeListener('home:focus', h)
  },
  // ---- Rich answers and the side sheet ----
  copyText: (text) => ipcRenderer.send('ui:copyText', String(text)),
  connections: {
    view: () => ipcRenderer.invoke('connections:view'),
    add: (p) => ipcRenderer.invoke('connections:add', p),
    remove: (id) => ipcRenderer.invoke('connections:remove', id),
    enable: (id, on) => ipcRenderer.invoke('connections:enable', id, on),
    check: (id) => ipcRenderer.invoke('connections:check', id),
    signIn: (id) => ipcRenderer.invoke('connections:signIn', id),
    setKey: (id, key) => ipcRenderer.invoke('connections:setKey', id, key),
    importFrom: (app, names) => ipcRenderer.invoke('connections:import', app, names),
    link: (agentId, service, account) => ipcRenderer.invoke('connections:link', agentId, service, account),
    unlink: (agentId, service) => ipcRenderer.invoke('connections:unlink', agentId, service),
    open: (url) => ipcRenderer.send('connections:open', url),
    pickFolder: () => ipcRenderer.invoke('connections:pickFolder'),
  },
  answerElicit: (id, action, values) => ipcRenderer.send('elicit:answer', id, action, values),
  refreshCodingLimits: () => ipcRenderer.invoke('coding:refreshLimits'),
  menuSearch: (q) => ipcRenderer.invoke('menu:search', q),
  menuRun: (path) => ipcRenderer.send('menu:run', path),
  clearClips: () => ipcRenderer.invoke('clips:clear'),
  // Connections (src/main/connect.ts).
  connect: {
    status: () => ipcRenderer.invoke('connect:status'),
    setMcpServer: (on) => ipcRenderer.invoke('connect:setMcpServer', on),
    addToClaude: () => ipcRenderer.invoke('connect:addToClaude'),
    copyEntry: () => ipcRenderer.send('connect:copyEntry'),
    addToolServer: (name, line, secret) => ipcRenderer.invoke('connect:addToolServer', name, line, secret),
    removeToolServer: (id) => ipcRenderer.invoke('connect:removeToolServer', id),
    setToolServerEnabled: (id, enabled) => ipcRenderer.invoke('connect:setToolServerEnabled', id, enabled),
    checkToolServer: (id) => ipcRenderer.invoke('connect:checkToolServer', id),
    checkUpdates: () => ipcRenderer.invoke('connect:checkUpdates'),
    downloadUpdate: () => ipcRenderer.send('connect:downloadUpdate'),
    skipUpdate: () => ipcRenderer.send('connect:skipUpdate'),
    openMail: () => ipcRenderer.send('connect:openMail'),
  },
  openSheet: (id) => ipcRenderer.send('sheet:open', id ?? ''),
  getSheet: () => ipcRenderer.invoke('sheet:get'),
  onSheet: (cb) => {
    const h = (_: unknown, s: Parameters<typeof cb>[0]) => cb(s)
    ipcRenderer.on('sheet:state', h)
    return () => ipcRenderer.removeListener('sheet:state', h)
  },
  closeSheet: () => ipcRenderer.send('sheet:close'),
  sheetNav: (delta) => ipcRenderer.send('sheet:nav', delta),
  sheetInteractive: (on) => ipcRenderer.send('sheet:interactive', Boolean(on)),
  sheetDrag: (phase) => ipcRenderer.send('sheet:drag', phase === 'end' ? 'end' : 'start'),
  sheetDock: () => ipcRenderer.send('sheet:dock'),
  trayInfo: () => ipcRenderer.invoke('tray:info'),
  onTrayInfo: (cb) => {
    const h = (_: unknown, i: Parameters<typeof cb>[0]) => cb(i)
    ipcRenderer.on('tray:info', h)
    return () => ipcRenderer.removeListener('tray:info', h)
  },
  trayAction: (action) => ipcRenderer.send('tray:action', action),
  trayAsk: (text) => ipcRenderer.send('tray:ask', text),
  traySize: (height) => ipcRenderer.send('tray:size', height),
  openTray: () => ipcRenderer.send('tray:open'),
}

contextBridge.exposeInMainWorld('watson', api)
