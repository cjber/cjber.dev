import type { Slot, Volatility } from './types'

// No provider in this table publishes per-spin variance, so sdPerSpin comes from the
// volatility class. The values are the spread of one spin's return per unit stake that a
// class implies: low-volatility games pay small, frequent wins (sd near 4), while very high
// volatility games put most of their RTP into rare top prizes (sd near 20). The engine uses
// sd only to shape the payout distribution, and EV is far more sensitive to rtp.
const SD_BY_VOLATILITY: Record<Volatility, number> = {
  low: 4,
  medium: 7,
  high: 12,
  very_high: 20,
}

type SlotData = Omit<Slot, 'id' | 'sdPerSpin'>

function slot(data: SlotData): Slot {
  const id = data.name
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return { id, sdPerSpin: SD_BY_VOLATILITY[data.volatility], ...data }
}

// RTP is the provider's default (highest) version. UK operators can run lower variants of
// many of these games, so the user should check the RTP in the game's info screen.
export const SLOTS: Slot[] = [
  slot({ name: 'Blood Suckers', provider: 'NetEnt', rtp: 0.98, volatility: 'low', maxWinX: 900, hitFrequency: 0.45, source: 'https://netent.com/games/blood-suckers' }),
  slot({ name: '1429 Uncharted Seas', provider: 'Thunderkick', rtp: 0.986, volatility: 'low', maxWinX: 670, hitFrequency: 0.412, source: 'https://www.thunderkick.com/games/1429-uncharted-seas' }),
  slot({ name: 'Starmania', provider: 'NextGen', rtp: 0.9787, volatility: 'low', maxWinX: 500, hitFrequency: 0.49, source: 'https://thecasinowizard.com/slots/starmania/' }),
  slot({ name: 'Jack Hammer', provider: 'NetEnt', rtp: 0.9696, volatility: 'low', maxWinX: 700, hitFrequency: 0.25, source: 'https://netent.com/games/jack-hammer' }),
  slot({ name: 'Steam Tower', provider: 'NetEnt', rtp: 0.9704, volatility: 'medium', maxWinX: 1000, hitFrequency: 0.33, source: 'https://netent.com/games/steam-tower' }),
  slot({ name: 'Starburst', provider: 'NetEnt', rtp: 0.9608, volatility: 'low', maxWinX: 800, hitFrequency: 0.23, source: 'https://netent.com/games/starburst' }),
  slot({ name: 'Twin Spin', provider: 'NetEnt', rtp: 0.9655, volatility: 'medium', maxWinX: 1000, hitFrequency: 0.28, source: 'https://netent.com/games/twin-spin' }),
  slot({ name: 'Divine Fortune', provider: 'NetEnt', rtp: 0.9659, volatility: 'medium', maxWinX: 1000, hitFrequency: 0.2, source: 'https://netent.com/games/divine-fortune' }),
  slot({ name: "Gonzo's Quest", provider: 'NetEnt', rtp: 0.9597, volatility: 'high', maxWinX: 2200, hitFrequency: 0.41, source: 'https://netent.com/games/gonzos-quest' }),
  slot({ name: 'Jungle Spirit: Call of the Wild', provider: 'NetEnt', rtp: 0.9647, volatility: 'high', maxWinX: 7700, hitFrequency: 0.17, source: 'https://netent.com/games/jungle-spirit-call-of-the-wild' }),
  slot({ name: 'Dead or Alive 2', provider: 'NetEnt', rtp: 0.968, volatility: 'very_high', maxWinX: 111111, hitFrequency: 0.3, source: 'https://netent.com/games/dead-or-alive-2' }),
  slot({ name: 'Fire Joker', provider: "Play'n GO", rtp: 0.9615, volatility: 'medium', maxWinX: 800, source: 'https://slotcatalog.com/en/slots/Fire-Joker' }),
  slot({ name: 'Book of Dead', provider: "Play'n GO", rtp: 0.9621, volatility: 'high', maxWinX: 5000, source: 'https://slotcatalog.com/en/slots/Book-of-Dead' }),
  slot({ name: 'Legacy of Dead', provider: "Play'n GO", rtp: 0.9658, volatility: 'high', maxWinX: 5000, source: 'https://slotcatalog.com/en/slots/Legacy-of-Dead' }),
  slot({ name: 'Reactoonz', provider: "Play'n GO", rtp: 0.9651, volatility: 'high', maxWinX: 4570, source: 'https://slotcatalog.com/en/slots/Reactoonz' }),
  slot({ name: 'Jokerizer', provider: 'Yggdrasil', rtp: 0.98, volatility: 'high', maxWinX: 6000, source: 'https://www.yggdrasilgaming.com/games/jokerizer' }),
  slot({ name: 'White Rabbit Megaways', provider: 'Big Time Gaming', rtp: 0.9724, volatility: 'high', maxWinX: 17420, hitFrequency: 0.267, source: 'https://www.olbg.com/slots/games/white-rabbit-megaways' }),
  slot({ name: 'Bonanza Megaways', provider: 'Big Time Gaming', rtp: 0.96, volatility: 'high', maxWinX: 26000, source: 'https://slotcatalog.com/en/slots/Bonanza-Megaways' }),
  slot({ name: 'Money Train 2', provider: 'Relax Gaming', rtp: 0.964, volatility: 'very_high', maxWinX: 50000, source: 'https://slotcatalog.com/en/slots/Money-Train-2' }),
  slot({ name: 'Big Bad Wolf', provider: 'Quickspin', rtp: 0.9734, volatility: 'high', maxWinX: 1225, source: 'https://slotcatalog.com/en/slots/Big-Bad-Wolf' }),
  slot({ name: 'Big Bass Bonanza', provider: 'Pragmatic Play', rtp: 0.9671, volatility: 'high', maxWinX: 2100, source: 'https://www.pragmaticplay.com/en/games/big-bass-bonanza/' }),
  slot({ name: 'Sweet Bonanza', provider: 'Pragmatic Play', rtp: 0.9648, volatility: 'high', maxWinX: 21100, source: 'https://www.pragmaticplay.com/en/games/sweet-bonanza/' }),
  slot({ name: 'Gates of Olympus', provider: 'Pragmatic Play', rtp: 0.965, volatility: 'high', maxWinX: 5000, source: 'https://www.pragmaticplay.com/en/games/gates-of-olympus/' }),
  slot({ name: 'Wolf Gold', provider: 'Pragmatic Play', rtp: 0.9601, volatility: 'medium', maxWinX: 2500, source: 'https://www.pragmaticplay.com/en/games/wolf-gold/' }),
  slot({ name: 'Mustang Gold', provider: 'Pragmatic Play', rtp: 0.9653, volatility: 'high', maxWinX: 12000, source: 'https://www.pragmaticplay.com/en/games/mustang-gold/' }),
  slot({ name: "Fishin' Frenzy", provider: 'Blueprint Gaming', rtp: 0.9612, volatility: 'medium', source: 'https://www.blueprintgaming.com/games/fishin-frenzy' }),
  slot({ name: 'Eye of Horus', provider: 'Blueprint Gaming', rtp: 0.9631, volatility: 'medium', source: 'https://www.blueprintgaming.com/games/eye-of-horus' }),
  slot({ name: 'Rainbow Riches', provider: 'Barcrest', rtp: 0.95, volatility: 'medium', maxWinX: 500, source: 'https://slotcatalog.com/en/slots/Rainbow-Riches' }),
  slot({ name: 'Thunderstruck II', provider: 'Games Global', rtp: 0.9665, volatility: 'high', maxWinX: 8000, source: 'https://slotcatalog.com/en/slots/Thunderstruck-II' }),
  slot({ name: 'Immortal Romance', provider: 'Games Global', rtp: 0.9686, volatility: 'high', maxWinX: 12150, source: 'https://slotcatalog.com/en/slots/Immortal-Romance' }),
]
