// One small switch between Watson's two big views: the dashboard and the toolbox. The same two icons in the dashboard
// (when it's part of the notch) and in the toolbox's header; the one you're in is lit, the other one takes you there
// (the one you leave folds away first, then the other opens).
import { Grid, ToolboxIcon } from './components/Icons'

export function ViewToggle({ current }: { current: 'dashboard' | 'toolbox' }) {
  return (
    <div className="view-toggle" role="radiogroup" aria-label="Dashboard or toolbox">
      <button
        role="radio"
        aria-checked={current === 'dashboard'}
        className={current === 'dashboard' ? 'on' : ''}
        aria-label="Dashboard"
        title="Dashboard"
        onClick={() => current !== 'dashboard' && window.watson.openWindow()}
      >
        <Grid size={12} />
      </button>
      <button
        role="radio"
        aria-checked={current === 'toolbox'}
        className={current === 'toolbox' ? 'on' : ''}
        aria-label="Toolbox"
        title="Toolbox"
        onClick={() => current !== 'toolbox' && window.watson.toolbox.open(true)}
      >
        <ToolboxIcon size={12} />
      </button>
    </div>
  )
}
