// Data-driven UIA region classification rules for Antigravity IDE and App.
export const DEFAULT_UIA_RULES = [
  {
    region: 'chatInput',
    role: 'ComboBox|Edit',
    nameRe: '^(message input|ask anything|chat input|ask antigravity|type a message|send a message|message antigravity|prompt)',
    zone: 'bottom',
  },
  {
    region: 'sidePane',
    role: 'Document',
    aidRe: '^active-frame$',
    nameRe: '^agent$',
    maxWidthFrac: 0.85,
  },
  {
    region: 'sidePane',
    role: 'Group|Pane',
    aidRe: '^workbench\\.parts\\.auxiliarybar$',
    maxWidthFrac: 0.85,
  },
  {
    region: 'sidePane',
    role: 'Document',
    aidRe: '^RootWebArea$',
    zone: 'right',
    maxWidthFrac: 0.85,
  },
  {
    region: 'sidebar',
    role: 'Group|Pane|Custom',
    aidRe: '^workbench\\.parts\\.sidebar$',
    maxWidthFrac: 0.45,
  },
  {
    region: 'editorPane',
    role: 'Group|Pane|Custom',
    aidRe: '^workbench\\.parts\\.editor$',
  },
  {
    region: 'terminal',
    role: 'Group|Pane',
    aidRe: '^workbench\\.parts\\.panel$',
    zone: 'bottom',
  },
  {
    region: 'terminal',
    role: 'Group|Pane|Document|Edit',
    nameRe: 'terminal',
    zone: 'bottom',
  },
  {
    region: 'editorTab',
    role: 'TabItem',
    clsRe: '\\btab\\b',
    zone: 'top',
  },
  {
    region: 'approvalButton',
    role: 'Button',
    nameRe: '^(accept|allow|run|approve|always allow)\\b',
  },
  {
    region: 'runningControl',
    role: 'Button',
    nameRe: '^(stop|cancel|stop generating|cancel generation|abort)\\b',
  },
];
