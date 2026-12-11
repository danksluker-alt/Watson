import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixWeekdays, DATE_RULES, holdWidgetDates, nowLine, resolveWeekdayDay, widgetDates } from '../src/shared/widgetDates.ts'

// Sunday, November 29, 2026, 3 pm: the day the owner asked about Canvas.
const now = new Date(2026, 10, 29, 15, 0)
const ymd = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`

test('a bare "Tue 3" is the nearest Tuesday the 3rd (Nov 3), not a day this week', () => {
  assert.equal(ymd(resolveWeekdayDay(2, 3, now)!), '2026-11-3')
  assert.equal(ymd(resolveWeekdayDay(3, 4, now)!), '2026-11-4')
  // Monday the 30th is tomorrow.
  assert.equal(ymd(resolveWeekdayDay(1, 30, now)!), '2026-11-30')
})

test('dates are read from widget items in the forms widgets use', () => {
  const ds = widgetDates('Attendance - 11/03/26 · Tue 3, 11:59 PM\nExam 3 · Dec 2\nQuiz 4/5', now).map(ymd)
  assert.deepEqual(ds.sort(), ['2026-11-3', '2026-11-3', '2026-12-2', '2026-4-5'].sort())
  // A time is not a date.
  assert.deepEqual(widgetDates('Due at 11:59 PM', now), [])
})

test('"tonight" and "tomorrow" for weeks-old items are replaced by what the dates say', () => {
  const items = 'Attendance - 11/03/26 · Tue 3, 11:59 PM\nAttendance - 11/04/26 · Wed 4, 10:00 AM'
  const reply = 'Your Canvas To-do lists two attendance entries for MATH 112, one due tonight at 11:59 PM and one tomorrow at 10:00 AM. There is also a note about Exam 3.'
  const out = holdWidgetDates(reply, widgetDates(items, now), now)
  assert.ok(!/tonight|tomorrow/i.test(out), out)
  assert.match(out, /dated Nov 3, Nov 4, so they're past due/)
  assert.match(out, /looks out of date/)
  assert.match(out, /^Your Canvas To-do lists two attendance entries for MATH 112\. Those items are dated/)
  assert.match(out, /Exam 3\.$/)
})

test('real "tonight" and "tomorrow" stay', () => {
  const reply = 'Your essay is due tonight at 11:59 PM.'
  assert.equal(holdWidgetDates(reply, widgetDates('Essay · Sun 29, 11:59 PM', now), now), reply)
  assert.equal(holdWidgetDates('Quiz tomorrow.', widgetDates('Quiz · Nov 30', now), now), 'Quiz tomorrow.')
  // No dates to check: unchanged.
  assert.equal(holdWidgetDates('Due tonight.', [], now), 'Due tonight.')
})

test('the widget read says what day it is', () => {
  assert.match(nowLine(now), /Sunday, November 29, 2026, 3:00/)
})

test('a widget still showing November in December: "this Monday, the 9th" becomes Nov 9, past, and the reply opens with a warning', () => {
  const dec7 = new Date(2026, 11, 7, 11, 0) // Monday, Dec 7
  assert.equal(fixWeekdays('HW #51 is due this Monday, the 9th, at 11:59 PM.', dec7), 'HW #51 is due Monday, Nov 9, already past, at 11:59 PM.')
  // A real date coming up stays as it is.
  assert.equal(fixWeekdays('Quiz on Wednesday the 9th.', dec7), 'Quiz on Wednesday the 9th.')
  const items = 'HW #51 - 4.7 Optimization Problems · Mon 9, 11:59 PM\nAttendance - 11/09/26'
  const out = holdWidgetDates('No homework is due today, sir. Your Canvas widget shows HW #51 due this Monday, the 9th, at 11:59 PM.', widgetDates(items, dec7), dec7)
  assert.match(out, /^Heads up: this widget hasn't refreshed since about Nov 9, so it's out of date\. No homework/)
  assert.match(out, /Monday, Nov 9, already past/)
  // A widget with something recent gets no warning.
  assert.ok(!/Heads up/.test(holdWidgetDates('Your essay is due Dec 8.', widgetDates('Essay · Dec 8', dec7), dec7)))
})

test('Watson’s own “right now” line and date rules are not the widget’s dates', () => {
  const dec11 = new Date(2026, 11, 11, 18, 0)
  const widget = `${nowLine(dec11)} ${DATE_RULES}\nTo-do: Attendance - 11/15/26 · Sun 15, 11:59 PM; Attendance - 11/16/26 · Mon 16, 10:00 AM`
  const dates = widgetDates(widget, dec11)
  assert.ok(dates.length > 0 && dates.every((d) => d < new Date(2026, 10, 30)), `dates: ${dates.map((d) => d.toDateString())}`)
  const said = holdWidgetDates('One due tonight at 11:59 PM and one tomorrow at 10:00 AM.', dates, dec11, true)
  assert.ok(!/tonight|tomorrow/.test(said) && /out of date/.test(said), said)
})
