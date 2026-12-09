// The MacBook's keyboard: its real rows and legends (shared by the drawn keyboard in app.js and the 3D one in mac3d.js).
// [legend, width in units, code, corner] — legend "a|b" puts a over b (shifted symbols), corner l/r pins words to a side,
// g = a glyph (the function row), m = a modifier (symbol over word). 'arrows' = the inverted-T arrow keys.
const L = (s) => s.split(' ').map((k) => [k.toUpperCase(), 1, /^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : ''])
export const KEYS = [
  [['esc', 1.5, 'Escape', 'l'], ...['☼', '☀', '⊞', '⌕', '🎙', '☾', '⏪', '⏯', '⏩', '🔇', '🔉', '🔊'].map((g, i) => [g, 1, `F${i + 1}`, 'g']), ['', 1, 'touch']],
  [['~|`', 1, 'Backquote'], ...'!|1 @|2 #|3 $|4 %|5 ^|6 &|7 *|8 (|9 )|0'.split(' ').map((k, i) => [k, 1, `Digit${(i + 1) % 10}`]), ['_|-', 1, 'Minus'], ['+|=', 1, 'Equal'], ['delete', 1.5, 'Backspace', 'r']],
  [['tab', 1.5, 'Tab', 'l'], ...L('q w e r t y u i o p'), ['{|[', 1, 'BracketLeft'], ['}|]', 1, 'BracketRight'], ['||\\', 1, 'Backslash']],
  [['caps lock', 1.8, 'CapsLock', 'l'], ...L('a s d f g h j k l'), [':|;', 1, 'Semicolon'], ['"|\'', 1, 'Quote'], ['return', 1.8, 'Enter', 'r']],
  [['shift', 2.35, 'ShiftLeft', 'l'], ...L('z x c v b n m'), ['<|,', 1, 'Comma'], ['>|.', 1, 'Period'], ['?|/', 1, 'Slash'], ['shift', 2.35, 'ShiftRight', 'r']],
  [['fn 🌐', 1, 'Fn', 'l'], ['⌃|control', 1, 'ControlLeft', 'm'], ['⌥|option', 1, 'AltLeft', 'm'], ['⌘|command', 1.25, 'MetaLeft', 'm'], ['', 5, 'Space'], ['⌘|command', 1.25, 'MetaRight', 'm'], ['⌥|option', 1, 'AltRight', 'm'], 'arrows'],
]
