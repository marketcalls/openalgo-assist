/**
 * Everyday questions whose words stand on far too many pages. Their answers are chosen by hand and come first.
 * The build stops when one of these sections is gone. Keep the list short: a rule that helps many questions is better.
 */
const PINS: [question: RegExp, answers: string[]][] = [
  [/^(?:what(?:'s| is)|whats|tell me about|explain|about|introduction to)?\s*open ?algo(?: kya hai| kya h| means?)?$/, ["docs/what-is-openalgo", "docs/why-to-build-with-openalgo", "web/faq"]],
  [
    /^(?:(?:why|how come)\b.*)?\b(?:my |the |an? )?orders?(?: is| was| are| were| got| gets| getting| kyu| kyun| kyon)*(?: being)? (?:rejected|reject|refused|rejection)(?: ho.*| by.*)?$/,
    ["docs/cli/troubleshooting#an-order-is-refused", "docs/api-documentation/v1/orders-api/orderstatus#order-status-values", "web/static-ip#how-broker-whitelisting-works"],
  ],
  [
    /^(?:why\b.*)?\b(?:history|historical data|candles?)\b.*\b(?:empty|no data|nothing|blank|missing)\b/,
    ["docs/api-documentation/v1/data-api/history#notes", "docs/api-documentation/v1/data-api/intervals#notes"],
  ],
  [
    // Only words of this question, because "how do I get the API key of Fyers" is about the key of a broker.
    /^(?:(?:how|where|can|do|does|i|we|to|get|find|see|copy|create|generate|is|my|the|an?|openalgo) )*api ?key(?: (?:in|from|for|of|openalgo|kaha|kahan|kaise|milega|milegi|mile|banaye|hai))*$/,
    ["docs/cli/authentication#log-in", "docs/security/practices#rest-api-keys"],
  ],
  [
    /^(?:how|what|can|turn|switch|enable|disable|activate|start|openalgo)?\b.{0,60}\b(?:analy[sz]er|sandbox)(?: mode)?\b(?! (?:toggle|test)).{0,80}\b(?:on|off|enable|disable|activate|start|different|difference|kya hai|kaise)\b/,
    ["docs/new-features/api-analyzer"],
  ],
  [/^(?:how (?:do|can) (?:i|we) )?(?:turn on|turn off|switch on|switch off|switch to|enable|disable|activate|start|use) (?:the )?(?:analy[sz]er|sandbox)(?: mode)?(?: in openalgo)?$/, ["docs/new-features/api-analyzer#enable-and-verify", "docs/cli/command-reference#analyzer-sandbox-mode"]],
  [/^what(?:'s| is) (?:the )?(?:analy[sz]er|sandbox)(?: mode)?(?: in openalgo)?$/, ["docs/new-features/api-analyzer"]],
  [/\b(?:connect|set ?up|setup|login|log in|link|add|start with)\b.{0,30}\bdelta(?: exchange)?\b|\bdelta exchange\b.{0,20}\b(?:setup|set up|login|log in|connect|kaise)\b/, ["docs/crypto/exchanges/delta-exchange#save-the-keys-in-openalgo"]],
  [/\b(?:connect|set ?up|setup|login|log in|link|add|start with)\b.{0,30}\bcoin ?dcx\b|\bcoin ?dcx\b.{0,20}\b(?:setup|set up|login|log in|connect|kaise)\b/, ["docs/crypto/exchanges/coindcx#step-4-save-the-api-key-and-secret"]],
  [
    /^(?:(?:how|to|do|can|i|we|you|please|the|my|a|an|in|on|it|quick|fast|easy|simple|first|time|step|by|guide|setup|set|up|install|installing|installation|installer|get|getting|start|started|download|begin|with|for|open ?algo|kaise|kare|karu|karna|hai|windows|mac|macos|linux|ubuntu|laptop|pc|computer|local|locally|new|latest|command|commands|procedure|steps|web) )*(?:setup|set up|install|installation|installing|getting started|get started|installer|download)(?: (?:open ?algo|on|in|my|the|a|for|windows|mac|macos|linux|ubuntu|laptop|pc|computer|locally|guide|steps|step|by|kaise|kare|karu|karna|hai|command|commands|procedure|web))*$/,
    ["docs/installation-guidelines/getting-started#install-commands", "docs/installation-guidelines/getting-started#connect-your-broker-after-installation", "docs/connect-brokers/broker-configuration"],
  ],
  [/\b(?:update|upgrade|updating|upgrading)\b(?!.*\b(?:cli|order|orders|strategy|stop)\b).{0,20}\bopen ?algo\b|\bopen ?algo\b.{0,20}\b(?:update|upgrade)\b(?!.*\b(?:order|cli)\b)/, ["docs/installation-guidelines/getting-started#install-commands"]],
  [
    /(?:^| )env(?: file)?\b.{0,40}\b(?:set ?up|setup|edit|configure|create|broker|keys?|where)\b|\b(?:set ?up|setup|edit|configure|create|where)\b.{0,40}(?:^| )env\b|\b(?:where|how)\b.{0,30}\b(?:enter|put|save|add|paste)\b.{0,30}\bbroker(?:'s|s)?\b.{0,20}\b(?:keys?|secret)\b|^(?:how (?:do|can) (?:i|we) |how to )?(?:connect|set ?up|configure|add|change|switch)(?: to)?(?: my| a| the| another)? brokers?(?: (?:in|to|with) open ?algo)?$/,
    ["docs/connect-brokers/broker-configuration#add-keys", "docs/connect-brokers/broker-configuration#new-installations", "docs/connect-brokers/broker-configuration#existing-env-keys-come-first"],
  ],
  [
    /\b(?:internet|wifi|network|power|electricity|laptop|computer|pc)\b.{0,30}\b(?:disconnects?|cut|goes|gone|fails?|sleeps?|off|offline|drops?|shuts?|down)\b/,
    ["docs/trading-platform/python/live-trading/06-restarts-and-results#when-the-session-stops-unexpectedly", "docs/new-features/fast-scalper#operational-notes", "docs/openalgo-desktop/openalgo-desktop/troubleshooting-and-faq#does-it-keep-trading-when-i-close-it-or-when-the-computer-sleeps"],
  ],
  [/^(?:what(?:'s| is) )?open ?script(?: kya hai)?$/, ["web/script/getting-started/introduction", "docs/new-features/openscript"]],
  [/\b(?:install|installation|installing|setup|set up|download|get)\b.{0,20}\b(?:cli|command line)\b|\bcli\b.{0,20}\b(?:install|installation|setup|set up)\b/, ["docs/cli/installation#install", "docs/cli/installation#what-you-need"]],
  [/\bdocker\b.{0,30}\b(?:install|installation|setup|set up)\b(?!.*desktop)|\b(?:install|installation|run|setup|set up)\b.{0,30}\bdocker\b(?!.*desktop)/, ["docs/installation-guidelines/getting-started#docker"]],
  [/\binstall\b.{0,30}\bpython (?:sdk|library|package|client)\b|\bpip install open ?algo\b/, ["docs/trading-platform/python"]],
  [/\b(?:uninstall|remove|delete)\b.{0,20}\b(?:cli|command line)\b|\bcli\b.{0,20}\b(?:uninstall|remove)\b/, ["docs/cli/installation#remove"]],
  [/^is open ?algo (?:really |completely )?free|^(?:what does |how much (?:does|is) )?open ?algo (?:cost|price|pricing)s?$/, ["docs/why-to-build-with-openalgo#open-source-freedom", "web/faq"]],
];

/** All sections named above, for the build. */
export const pinned = (): string[] => [...new Set(PINS.flatMap(([, answers]) => answers))];

/** The hand-picked answers of a question, or none. */
export function pinsFor(question: string): string[] {
  const plain = question.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  return PINS.find(([asked]) => asked.test(plain))?.[1] ?? [];
}
