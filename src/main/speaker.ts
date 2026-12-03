// Turns streamed text into whole sentences for the voice, so Watson starts
// talking after the first sentence instead of waiting for the full answer.

export function forSpeech(s: string): string {
  return s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*#+\s*/gm, '')
    .replace(/[*_~>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export class Speaker {
  private buf = ''
  private said = 0
  private say: (sentence: string) => void

  constructor(say: (sentence: string) => void) {
    this.say = say
  }

  push(delta: string) {
    this.buf += delta
    for (;;) {
      // The very first piece may end at a comma or dash once it's about five words long: the voice starts sooner, while
      // the rest is still arriving. After that, whole sentences (they sound better than fragments).
      const first = this.said === 0
      const re = first ? /[.!?…:;,—–](?=\s)|\n/g : /[.!?…:;](?=\s)|\n/g
      let cut = -1
      let m: RegExpExecArray | null
      while ((m = re.exec(this.buf))) {
        const soft = /[,—–]/.test(m[0])
        if (m[0] === '\n' || m.index + 1 >= (soft ? 28 : 24)) {
          cut = m.index + 1
          break
        }
      }
      if (cut < 0) return
      const sentence = this.buf.slice(0, cut)
      this.buf = this.buf.slice(cut)
      this.out(sentence)
    }
  }

  flush() {
    const rest = this.buf
    this.buf = ''
    this.out(rest)
  }

  private out(s: string) {
    const clean = forSpeech(s)
    if (!/[\p{L}\p{N}]/u.test(clean)) return
    this.said++
    this.say(clean)
  }
}
