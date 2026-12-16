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
  'at-the-dungeon-forever': 'At the Dungeon Forever',
  'bagquestsweep': 'Bag Quest Sweep',
  'buff-gratuity': 'Buff Gratuity',
  'craftclipboard': 'Craft Clipboard',
  'gathering-guide-forever': 'Gathering Guide Forever',
  'ground-aoe-forever': 'Ground AoE Forever',
  'hud-forever': 'HUD Forever',
  'journal-retirees': 'Journal Retirees',
  'ledger-forever': 'Ledger Forever',
  'macro-shelf': 'Macro Shelf',
  'natter-forever': 'Natter Forever',
  'portrait-only': 'Portrait Only',
  'recipe-scout-forever': 'Recipe Scout Forever',
  'spec-renamer': 'Spec Renamer',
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
      'at-the-dungeon-forever',
      'bagquestsweep',
      'buff-gratuity',
      'craftclipboard',
      'gathering-guide-forever',
      'ground-aoe-forever',
      'hud-forever',
      'journal-retirees',
      'kiln-forever',
      'ledger-forever',
      'legacy-forever',
      'macro-assist-forever',
      'macro-shelf',
      'natter-forever',
      'portrait-only',
      'recipe-scout-forever',
      'shortest-path-forever',
      'skillup-forever',
      'spec-renamer',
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
      'cave-curtain',
      'classic-structure-swap',
      'clearsight-glasses',
      'duskward',
      'hearth-and-comfort',
      'mythic-villages',
      'phaseghost',
      'regional-resources',
      'retrostructures',
      'stillborough',
      'tnt-witness',
      'trail-bearing',
      'zombie-golems',
    ],
  },
  {
    name: 'Terraria mods',
    projects: [
      'activation-paint',
      'boss-practice-modded',
      'class-zenith-weapons',
      'cursor-opacity-toggle',
      'echo-weapons',
      'enemy-minion-conversion',
      'enemy-pathfinding',
      'eyeball-bosses',
      'ghost-block-wand',
      'goblin-tinkerer-prefixes',
      'gravekeeper-npc',
      'greater-stink-potion',
      'legacy-console-interface',
      'lightning-rod-block',
      'lock-pvp-server',
      'lucky-horseshoe-accessories',
      'master-ninja-gear-iframe',
      'non-stealth-ranger-armor',
      'particle-effects-toggle',
      'player-above-sensor-resize',
      'preserve-ammo-effects',
      'remove-fog',
      'soapy-boots',
      'tile-grid-opacity',
      'ui-search-bar',
    ],
  },
  {
    name: 'Stardew Valley mods',
    projects: [
      'chest-name-on-open',
      'co-op-wedding-guests',
      'community-center-autopetter',
      'dynamic-economy',
      'faster-tea-bush-growth',
      'flying-truffle-pigs',
      'harder-fishing',
      'industrial-farm-buildings',
      'lock-facing-direction',
      'npc-meetup',
      'obsolete-mod-scanner',
      'remove-puppyfish-kittyfish',
      'restaurant-orders',
      'rude-dialogue-choices',
      'scheduled-reminders',
      'seasonal-silo-textures',
      'tilt-shift-god-rays',
      'trick-or-treat-candy-hunt',
      'walnut-room-missions',
      'world-seed-display',
    ],
  },
  { name: 'Websites', projects: ['cjber.dev', 'wow.cjber.dev', 'peon.gg'] },
]

// Active public repositories not listed in a group appear here, so a new
// repository does not hold up the daily snapshot refresh.
export const OTHER_GROUP = 'Other projects'

// Every other archived public repository is research code and lands here.
export const RESEARCH_GROUP = 'Research and geospatial work'
