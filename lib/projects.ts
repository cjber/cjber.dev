// Which public repositories the projects page lists, and under which heading.
// `npm run check-sync` fails when a grouped repository is not in lib/open-source.json.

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
  'gathering-guide-forever': 'Gathering Guide Forever',
  'ground-aoe-forever': 'Ground AoE Forever',
  'hud-forever': 'HUD Forever',
  'ledger-forever': 'Ledger Forever',
  'natter-forever': 'Natter Forever',
  'recipe-scout-forever': 'Recipe Scout Forever',
  'tradewind-forever': 'Tradewind Forever',
  'unit-layout-forever': 'Unit Layout Forever',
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
      'gathering-guide-forever',
      'ground-aoe-forever',
      'hud-forever',
      'kiln-forever',
      'ledger-forever',
      'legacy-forever',
      'macro-assist-forever',
      'natter-forever',
      'recipe-scout-forever',
      'shortest-path-forever',
      'skillup-forever',
      'tradewind-forever',
      'tweaks-forever',
      'unit-layout-forever',
      'zerosprey42-binds',
    ],
  },
  {
    name: 'Minecraft mods',
    projects: [
      'before-day-one',
      'carrionwake',
      'classic-structure-swap',
      'clearsight-glasses',
      'duskward',
      'hearth-and-comfort',
      'minecraft-tweaks',
      'mythic-villages',
      'overworld-odds',
      'phaseghost',
      'regional-resources',
      'retrostructures',
      'stillborough',
      'zombie-golems',
    ],
  },
  {
    name: 'Terraria mods',
    projects: [
      'boss-practice-modded',
      'class-zenith-weapons',
      'echo-weapons',
      'enemy-minion-conversion',
      'enemy-pathfinding',
      'eyeball-bosses',
      'gravekeeper-npc',
      'legacy-console-interface',
      'soapy-boots',
    ],
  },
  {
    name: 'Stardew Valley mods',
    projects: [
      'co-op-wedding-guests',
      'dynamic-economy',
      'flying-truffle-pigs',
      'industrial-farm-buildings',
      'npc-meetup',
      'obsolete-mod-scanner',
      'restaurant-orders',
      'rude-dialogue-choices',
      'tilt-shift-god-rays',
      'trick-or-treat-candy-hunt',
      'walnut-room-missions',
    ],
  },
  { name: 'Websites', projects: ['cjber.dev', 'wow.cjber.dev', 'peon.gg'] },
]

// Active public repositories not listed in a group appear here, so a new
// repository does not hold up the daily snapshot refresh.
export const OTHER_GROUP = 'Other projects'

// Every other archived public repository is research code and lands here.
export const RESEARCH_GROUP = 'Research and geospatial work'
