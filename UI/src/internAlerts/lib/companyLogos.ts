// Bundled employer marks, sourced from each company's site icon. Keeping them
// local makes the board fast and avoids a logo request per card or row.
const LOGO_FILES: Record<string, string> = {
  Adobe: 'adobe.png',
  Affirm: 'affirm.png',
  Airbnb: 'airbnb.png',
  'Akuna Capital': 'akuna-capital.png',
  Amazon: 'amazon.png',
  Anthropic: 'anthropic.png',
  Anyscale: 'anyscale.png',
  Apple: 'apple.png',
  'Applied Intuition': 'applied-intuition.png',
  Asana: 'asana.png',
  Autodesk: 'autodesk.png',
  'Block (Square / Cash App)': 'block-square-cash-app.png',
  'Character.ai': 'character-ai.png',
  Cisco: 'cisco.png',
  Coinbase: 'coinbase.png',
  Databricks: 'databricks.png',
  DoorDash: 'doordash.png',
  Duolingo: 'duolingo.png',
  eBay: 'ebay.png',
  Elastic: 'elastic.png',
  Figma: 'figma.png',
  GoFundMe: 'gofundme.png',
  Google: 'google.png',
  HPE: 'hpe.png',
  'Jane Street': 'jane-street.png',
  'Johnson & Johnson': 'johnson-johnson.png',
  'Jump Trading': 'jump-trading.png',
  Lyft: 'lyft.png',
  Microsoft: 'microsoft.png',
  Moloco: 'moloco.png',
  MongoDB: 'mongodb.png',
  Notion: 'notion.png',
  OpenAI: 'openai.png',
  Palantir: 'palantir.png',
  'Palo Alto Networks': 'palo-alto-networks.png',
  Pinecone: 'pinecone.png',
  Pinterest: 'pinterest.png',
  Point72: 'point72.png',
  'Pure Storage': 'pure-storage.png',
  Ramp: 'ramp.png',
  Reddit: 'reddit.png',
  Robinhood: 'robinhood.png',
  Roblox: 'roblox.png',
  Roku: 'roku.png',
  Rubrik: 'rubrik.png',
  Salesforce: 'salesforce.png',
  Samsara: 'samsara.png',
  'Samsung Research America': 'samsung-research-america.png',
  'Scale AI': 'scale-ai.png',
  Sim: 'sim.png',
  Spotify: 'spotify.png',
  Stripe: 'stripe.png',
  'Together AI': 'together-ai.png',
  Twilio: 'twilio.png',
  Vercel: 'vercel.png',
  Verkada: 'verkada.png',
  Visa: 'visa.png',
  Waymo: 'waymo.png',
  Workday: 'workday.png',
  Zoox: 'zoox.png',
};

const ALIASES: Record<string, string> = {
  Block: 'Block (Square / Cash App)',
  'J&J': 'Johnson & Johnson',
  'Johnson and Johnson': 'Johnson & Johnson',
  'Palo Alto': 'Palo Alto Networks',
  Square: 'Block (Square / Cash App)',
};

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const BY_NORMALIZED_NAME = new Map(
  Object.keys(LOGO_FILES).map((name) => [normalize(name), name]),
);

const BASE = import.meta.env.BASE_URL || '/';

/** The bundled logo path for a company, or null when we only have initials. */
export function companyLogoUrl(company: string): string | null {
  const trimmed = company.trim();
  const alias = ALIASES[trimmed];
  const canonical =
    (alias && LOGO_FILES[alias] ? alias : null) ||
    (LOGO_FILES[trimmed] ? trimmed : null) ||
    BY_NORMALIZED_NAME.get(normalize(trimmed));
  if (!canonical) return null;
  return `${BASE}company-logos/${LOGO_FILES[canonical]}`;
}
