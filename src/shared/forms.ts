// Filling a form on the Mac (fill_form): which fields Watson may fill, which stay the user's (passwords, card and
// bank numbers, government IDs), which button submits, and the card that shows progress. Pure, unit-tested.

export type FieldKind = 'text' | 'textarea' | 'combo' | 'checkbox' | 'radio' | 'popup' | 'secure'
export type FormField = { index: number; kind: FieldKind; label: string; value: string | boolean; enabled?: boolean }
export type FieldState = 'filled' | 'todo' | 'yours' | 'failed' | 'kept'
export type FormView = {
  /** One card per form: later steps replace it in place. */
  id: string
  app: string
  title: string
  fields: { label: string; value: string; state: FieldState; why?: string }[]
  step: 'reading' | 'filling' | 'review' | 'submitted'
  /** The button that submits, when the form has one. */
  submit?: string
}

/** Fields Watson never types into: the user fills them (a password manager, their card). */
const PRIVATE =
  /\b(pass(word|code|phrase)?|pin|card ?(number|no)|credit card|debit card|cvv|cvc|csc|security code|expir(y|ation)|ssn|social security|tax id|tin|routing|account (number|no)|iban|swift|bank account|passport (number|no)|driver'?s licen[cs]e (number|no)|one[- ]time code|verification code|2fa|otp)\b/i

export function isPrivateField(f: Pick<FormField, 'kind' | 'label'>): boolean {
  return f.kind === 'secure' || PRIVATE.test(f.label)
}

/**
 * The model's values, made safe: only fields that exist, are enabled and aren't private; a checkbox gets
 * "true"/"false". Returns what to send to the helper and what was refused (with why).
 */
export function planFill(fields: FormField[], values: { field: number; value: string }[]): { fill: { index: number; label: string; value: string }[]; refused: { index: number; why: string }[] } {
  const fill: { index: number; label: string; value: string }[] = []
  const refused: { index: number; why: string }[] = []
  for (const v of values) {
    const f = fields.find((x) => x.index === v.field)
    if (!f) {
      refused.push({ index: v.field, why: 'no such field' })
      continue
    }
    if (isPrivateField(f)) {
      refused.push({ index: f.index, why: 'private: the user fills it' })
      continue
    }
    if (f.enabled === false) {
      refused.push({ index: f.index, why: 'the field is locked' })
      continue
    }
    const value = f.kind === 'checkbox' || f.kind === 'radio' ? (/^(true|yes|1|on|checked|x)$/i.test(v.value.trim()) ? 'true' : 'false') : v.value.slice(0, 4000)
    fill.push({ index: f.index, label: f.label, value })
  }
  return { fill, refused }
}

/** The button that submits: Submit, Send, Apply, Save, Continue, Next, Done (in that order of preference). */
export function submitButton(buttons: string[]): string | undefined {
  const order = [/^submit\b/i, /^send\b/i, /^apply\b/i, /^(save|save and continue)\b/i, /^continue\b/i, /^next\b/i, /^(done|finish)\b/i, /^sign up\b/i, /^register\b/i]
  for (const re of order) {
    const hit = buttons.find((b) => re.test(b.trim()))
    if (hit) return hit
  }
  return undefined
}

const shown = (f: FormField) => (typeof f.value === 'boolean' ? (f.value ? 'Yes' : 'No') : f.value)

/** The card: every field with what's in it and whose it is. `done` = indices Watson filled; `failed` = why per index. */
export function formView(
  app: string,
  title: string,
  fields: FormField[],
  step: FormView['step'],
  done: Set<number> = new Set(),
  failed: Map<number, string> = new Map(),
  buttons: string[] = [],
  id = 'form',
): FormView {
  return {
    id,
    app,
    title,
    step,
    ...(submitButton(buttons) ? { submit: submitButton(buttons) } : {}),
    fields: fields.slice(0, 60).map((f) => {
      const value = isPrivateField(f) ? '' : String(shown(f)).slice(0, 120)
      const state: FieldState = isPrivateField(f) ? 'yours' : failed.has(f.index) ? 'failed' : done.has(f.index) ? 'filled' : value && value !== 'No' ? 'kept' : 'todo'
      return { label: f.label || `Field ${f.index + 1}`, value, state, ...(failed.has(f.index) ? { why: failed.get(f.index) } : {}) }
    }),
  }
}

/** For the model: compact, with which fields are the user's. */
export function fieldsForModel(fields: FormField[]): string {
  return fields
    .slice(0, 60)
    .map(
      (f) =>
        `${f.index}. ${f.label || '(no label)'} [${f.kind}${isPrivateField(f) ? ', the user fills it' : ''}${f.enabled === false ? ', locked' : ''}]${!isPrivateField(f) && shown(f) !== '' && shown(f) !== 'No' ? ` = “${String(shown(f)).slice(0, 80)}”` : ''}`,
    )
    .join('\n')
}
