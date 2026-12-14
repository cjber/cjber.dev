// Which public repositories the projects page lists, and under which heading.
// `npm run check-sync` fails when this disagrees with lib/open-source.json.

// Shown elsewhere on the page, not launched yet, or not projects at all.
export const EXCLUDED = [
  '.github',
  'atlas-forever',
  'cjber',
  'commissions-forever',
  'field-guide-forever',
  'forever-core',
  'hoard-forever',
  'kiln',
]

// Product names for repositories whose slug is not the name to show.
export const PROJECT_NAMES: Record<string, string> = {
  'adventure-guide-forever': 'Adventure Guide Forever',
  'chat-forever': 'Chat Forever',
  'gathering-guide-forever': 'Gathering Guide Forever',
  'hud-forever': 'HUD Forever',
  'ledger-forever': 'Ledger Forever',
  'tradewind-forever': 'Tradewind Forever',
  'legacy-forever': 'Legacy Forever',
  'shortest-path-forever': 'Shortest Path Forever',
  'skillup-forever': 'SkillUp Forever',
  'tweaks-forever': 'Tweaks Forever',
  'zerosprey42-binds': 'Zerosprey42 Binds',
  'kiln-forever': 'Kiln Forever',
  'macro-assist-forever': 'Macro Assist Forever',
}

// Public repositories that live outside the user account, as owner/name. The
// snapshot fetches them by name; the user's repository list never includes them.
export const EXTRA_REPOSITORIES = ['agent-labs-dev/deskpilot']

export const GROUPS = [
  { name: 'Developer tools', projects: ['deskpilot', 'keeper', 'oxide', 'hyprview', 'wowaddon'] },
  {
    name: 'WoW addons',
    projects: [
      'adventure-guide-forever',
      'chat-forever',
      'gathering-guide-forever',
      'hud-forever',
      'kiln-forever',
      'ledger-forever',
      'legacy-forever',
      'macro-assist-forever',
      'shortest-path-forever',
      'skillup-forever',
      'tradewind-forever',
      'tweaks-forever',
      'zerosprey42-binds',
    ],
  },
  { name: 'Personal website', projects: ['cjber.dev', 'wow.cjber.dev'] },
]

// Every other public repository is archived research code and lands here.
export const RESEARCH_GROUP = 'Research and geospatial work'
