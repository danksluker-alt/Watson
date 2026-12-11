// One part of a page that can't be drawn (an old or damaged saved card) is left out instead of blanking the whole window.
import { Component, type ReactNode } from 'react'

export class Safe extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(e: unknown) {
    console.warn('[watson] a part of the page could not be drawn:', e instanceof Error ? e.message.slice(0, 120) : 'unknown')
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}
