// UKGC-licensed online casinos with a UK promotions page. Every URL was checked with a
// real request from a UK address. mode 'browser' marks pages that render their offers
// with JavaScript or refuse plain requests. termsUrl is set only where the operator
// publishes terms specific to its welcome or bonus offers.

export interface Source {
  name: string
  url: string
  mode: 'fetch' | 'browser'
  termsUrl?: string
}

export const SOURCES: Source[] = [
  { name: 'Sky Vegas', url: 'https://www.skyvegas.com/promotions', mode: 'fetch' },
  { name: 'Sky Casino', url: 'https://www.skycasino.com/promotions', mode: 'fetch' },
  { name: 'Paddy Power Games', url: 'https://games.paddypower.com/promos', mode: 'fetch' },
  { name: 'Betfair Casino', url: 'https://casino.betfair.com/', mode: 'fetch' },
  { name: '888casino', url: 'https://www.888casino.com/promotions/', mode: 'fetch', termsUrl: 'https://www.888casino.com/promotions/deposit-welcome-uk/' },
  { name: 'Casumo', url: 'https://www.casumo.com/en-gb/promotions/', mode: 'fetch', termsUrl: 'https://www.casumo.com/en-gb/promotions/welcomeoffer-new/' },
  { name: 'Unibet', url: 'https://www.unibet.co.uk/casino', mode: 'fetch', termsUrl: 'https://www.unibet.co.uk/promotions/casino-promotions/free-spins-welcome-offer' },
  { name: 'LeoVegas', url: 'https://www.leovegas.co.uk/promotions', mode: 'fetch' },
  { name: 'Virgin Games', url: 'https://www.virgingames.com/', mode: 'fetch', termsUrl: 'https://www.virgingames.com/uk/casino-welcome-bonus' },
  { name: 'Jackpotjoy', url: 'https://www.jackpotjoy.com/', mode: 'fetch' },
  { name: 'Mecca Bingo', url: 'https://www.meccabingo.com/promotions', mode: 'fetch', termsUrl: 'https://www.meccabingo.com/promotions/mb-welcomeoffer-lo' },
  { name: 'Rainbow Riches Casino', url: 'https://www.rainbowrichescasino.com/', mode: 'fetch' },
  { name: 'MrQ', url: 'https://mrq.com/promotions', mode: 'fetch' },
  { name: 'BetMGM', url: 'https://www.betmgm.co.uk/promotions', mode: 'fetch', termsUrl: 'https://www.betmgm.co.uk/promotions/promotional-terms' },
  { name: 'Monopoly Casino', url: 'https://www.monopolycasino.com/promotions', mode: 'fetch', termsUrl: 'https://www.monopolycasino.com/casino-welcome-bonus' },
  { name: 'NetBet', url: 'https://casino.netbet.co.uk/promotions', mode: 'fetch', termsUrl: 'https://casino.netbet.co.uk/welcome-bonus-100' },
  { name: 'BetUK', url: 'https://www.betuk.com/promotions', mode: 'fetch', termsUrl: 'https://www.betuk.com/promotional-terms' },
  { name: 'Slingo', url: 'https://www.slingo.com/casino-promotions/', mode: 'fetch', termsUrl: 'https://www.slingo.com/bonus-policy/' },
  { name: 'Pink Casino', url: 'https://www.pinkcasino.co.uk/promotions', mode: 'fetch' },
  { name: 'Dream Vegas', url: 'https://www.dreamvegas.com/en-gb/promotions', mode: 'fetch', termsUrl: 'https://www.dreamvegas.com/en-gb/promotions/welcome-offer' },
  { name: 'Genting Casino', url: 'https://www.gentingcasino.com/promotions/', mode: 'fetch', termsUrl: 'https://www.gentingcasino.com/promotions/welcome-bonus/' },
  { name: 'Lottoland', url: 'https://www.lottoland.co.uk/promotions', mode: 'fetch' },
  { name: 'Bally Casino', url: 'https://www.ballycasino.co.uk/', mode: 'fetch' },
  { name: 'Spin and Win', url: 'https://www.spinandwin.com/promotions', mode: 'fetch', termsUrl: 'https://www.spinandwin.com/promotions/saw-newwelcomeoffer20-lo' },
  { name: 'HeySpin', url: 'https://www.heyspin.com/promotions', mode: 'fetch', termsUrl: 'https://www.heyspin.com/promotions/welcome-offer' },
  { name: 'Highbet', url: 'https://www.highbet.co.uk/promotions', mode: 'fetch', termsUrl: 'https://www.highbet.co.uk/promotions/casino-welcome-offer' },
  { name: 'Casushi', url: 'https://www.casushi.com/promotions', mode: 'fetch', termsUrl: 'https://www.casushi.com/information/bonusterms/' },
  { name: 'Bet442', url: 'https://www.bet442.co.uk/promotions/', mode: 'fetch', termsUrl: 'https://www.bet442.co.uk/promotions/welcome-offer-deposit-match-up-to-50/' },
  { name: 'Slots Magic', url: 'https://www.slotsmagic.com/promotions/', mode: 'fetch', termsUrl: 'https://www.slotsmagic.com/promotions/welcome-offer/' },
  { name: 'Spin Genie', url: 'https://www.spingenie.com/promotions/', mode: 'fetch', termsUrl: 'https://www.spingenie.com/promotions/slots-welcome-bonus/' },
  { name: 'Mega Casino', url: 'https://www.megacasino.com/promotions/', mode: 'fetch', termsUrl: 'https://www.megacasino.com/bonus-policy/' },
  { name: 'Casimba', url: 'https://www.casimba.com/en-gb/promotions', mode: 'fetch', termsUrl: 'https://www.casimba.com/en-gb/promotions/welcome-offer' },
  { name: 'Barz', url: 'https://www.barz.com/en-gb/promotions', mode: 'fetch', termsUrl: 'https://www.barz.com/en-gb/promotions/terms' },
  { name: 'Peachy Games', url: 'https://www.peachygames.com/promotions', mode: 'fetch', termsUrl: 'https://www.peachygames.com/information/bonusterms/' },
  { name: 'Bzeebet', url: 'https://bzeebet.com/promotions/', mode: 'fetch' },
  { name: '32Red', url: 'https://www.32red.com/promotions', mode: 'browser', termsUrl: 'https://www.32red.com/welcome-offers/promotions' },
  { name: 'Hippodrome Online', url: 'https://www.hippodromeonline.com/promotions', mode: 'browser', termsUrl: 'https://hippodromeonline.com/gb/en/dyn/welcomebonusterms' },
  { name: 'bet365 Casino', url: 'https://casino.bet365.com/promotions', mode: 'browser' },
  { name: 'William Hill Vegas', url: 'https://vegas.williamhill.com/en-gb/promotions', mode: 'browser' },
  { name: 'Ladbrokes', url: 'https://www.ladbrokes.com/en/promo/offers', mode: 'browser', termsUrl: 'https://www.ladbrokes.com/en/p/promotions/casino/300fswelcomegaming' },
  { name: 'Coral', url: 'https://www.coral.co.uk/en/promo/offers', mode: 'browser' },
  { name: 'Grosvenor Casinos', url: 'https://www.grosvenorcasinos.com/promotions', mode: 'browser', termsUrl: 'https://www.grosvenorcasinos.com/promotions/welcome-offer' },
  { name: 'Mr Green', url: 'https://www.mrgreen.co.uk/promotions', mode: 'browser' },
  { name: 'kwiff', url: 'https://kwiff.com/casino/promotions', mode: 'browser' },
  { name: 'Gala Casino', url: 'https://www.galacasino.com/en/promo/offers', mode: 'browser', termsUrl: 'https://www.galacasino.com/en/p/promotions/welcomeoffer' },
  { name: 'Videoslots', url: 'https://www.videoslots.com/promotions', mode: 'browser', termsUrl: 'https://www.videoslots.com/welcome-bonus/' },
  { name: 'Duelz', url: 'https://www.duelz.com/en-gb/', mode: 'browser' },
  { name: 'Mr Vegas', url: 'https://www.mrvegas.com/promotions', mode: 'browser', termsUrl: 'https://www.mrvegas.com/welcome-bonus/' },
  { name: 'Admiral Casino', url: 'https://www.admiralcasino.co.uk/en/promotions', mode: 'browser' },
  { name: 'Foxy Bingo', url: 'https://www.foxybingo.com/en/promo/offers', mode: 'browser', termsUrl: 'https://www.foxybingo.com/en/p/promotions/welcome-offer-bingo' },
  { name: 'LiveScore Bet', url: 'https://www.livescorebet.com/uk/casino/promotions/', mode: 'browser' },
  { name: 'Virgin Bet', url: 'https://www.virginbet.com/casino/promotions/', mode: 'browser' },
  { name: 'All British Casino', url: 'https://www.allbritishcasino.com/en/promotions', mode: 'browser' },
  { name: 'Hyper Casino', url: 'https://www.hypercasino.com/en/promotions', mode: 'browser' },
  { name: 'Betway', url: 'https://betway.com/g/en/promotions', mode: 'browser' },
]
