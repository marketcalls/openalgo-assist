/** What the docs page of each broker says beyond its `plugin.json`: how the login works and which limits to know. */

export interface Note {
  text: string;
  /** Words on the broker's docs page. */
  quote: string;
}

export interface BrokerPage {
  /** Docs file. */
  page: string;
  /** Other names people use. */
  also?: string[];
  /**
   * What the login asks for. Left out for brokers that sign in on their own login page: the build sees that on the page.
   * `quote` is on the docs page; `code` is in the server's `utils/broker_setup_guide.py`, for what the page does not say.
   */
  login?: { text: string; quote?: string; code?: string };
  notes?: Note[];
}

const SAVED_KEYS = "One click. OpenAlgo signs in with the keys you saved.";
const XTS: Note[] = [
  { text: "You need two apps in the broker's developer portal, one for orders (Interactive) and one for market data.", quote: "Market Data API" },
  { text: "The broker must approve the apps before the keys work.", quote: "wait for approval from the broker" },
];
const page = (slug: string) => `connect-brokers/brokers/${slug}.md`;

export const BROKER_PAGES: Record<string, BrokerPage> = {
  aliceblue: { page: page("aliceblue") },
  angel: {
    page: page("angelone"),
    also: ["Angel Broking", "SmartAPI"],
    login: { text: "A short form in OpenAlgo asks for your Client ID, PIN and the current code from your authenticator app (TOTP).", quote: "Clicking Connect opens the AngelOne login form, which asks for three values" },
    notes: [{ text: "Turn on TOTP in the broker's portal first.", quote: "enable-totp" }],
  },
  arrow: { page: page("arrow"), notes: [{ text: "A static IP address is mandatory.", quote: "static IP is now mandatory as per the latest SEBI Circular" }] },
  coindcx: {
    page: "crypto/exchanges/coindcx.md",
    login: { text: SAVED_KEYS, code: '"saved_keys": "Login signs you in with one click using the keys you saved."' },
    notes: [
      { text: "The API key is bound to one IP address. Calls from any other address are refused.", quote: "CoinDCX binds the key to an IP address." },
      { text: "Options are for viewing only. Orders for options are not possible through the API.", quote: "CoinDCX has no API for option orders." },
      { text: "OpenAlgo slows its own requests to stay below the exchange's limits. Many open charts at once can get your address blocked for a while.", quote: "heavy bursts can get your IP blocked for a while" },
    ],
  },
  compositedge: { page: page("compositedge"), notes: [...XTS, { text: "Turn on TOTP in the developer portal first.", quote: "Enable TOTP (Two-Factor Authentication)" }] },
  definedge: {
    page: page("definedge"),
    login: { text: "OpenAlgo has a code sent to your registered mobile number or email, and you enter it in a short form.", code: "opens a short form in OpenAlgo and sends a \" \"one-time code to your registered mobile or email." },
  },
  deltaexchange: {
    page: "crypto/exchanges/delta-exchange.md",
    also: ["Delta", "Delta Exchange India"],
    login: { text: "One click. OpenAlgo signs in with the keys you saved; there is no login page.", quote: "There is no browser login step." },
    notes: [
      { text: "Only the IP addresses that you enter for the API key may use it.", quote: "Only whitelisted IPs will be permitted to interact with the trading API." },
      { text: "The API key needs the permission \"Trading\" for orders.", quote: "must be explicitly selected to allow order placement" },
    ],
  },
  dhan: {
    page: page("dhan"),
    notes: [
      { text: "The Trading APIs are free. The Data APIs (prices, history, option chain) cost extra: Rs 499 a month, or Rs 399 a month when paid yearly.", quote: "₹499/month (or ₹399/month billed yearly)" },
      { text: "TOTP is mandatory, and so is a static IP address since January 2026.", quote: "From **January 2026**, setting at least one **Static IP** will become mandatory." },
      { text: "You must log in every day.", quote: "Daily login to OpenAlgo Portal is mandatory." },
    ],
  },
  dhan_sandbox: {
    page: page("dhan-sandbox"),
    also: ["Dhan Sandbox"],
    login: { text: "One click. OpenAlgo signs in with the access token you saved; no login page opens.", quote: "does not open a Dhan login page" },
    notes: [{ text: "This is Dhan's own test system. No order reaches the real exchange. It is not the same as OpenAlgo's sandbox mode, which works with every broker.", quote: "not executing trades on the actual exchange" }],
  },
  firstock: {
    page: page("firstock"),
    login: { text: "A short form in OpenAlgo asks for your user ID, password and the code from your authenticator app (TOTP).", code: "enter \" \"your Firstock user ID, password and TOTP." },
    notes: [{ text: "No currency (CDS) and no commodities (MCX).", quote: "Currency (CDS) and commodity (MCX) segments are not part of this integration" }],
  },
  fivepaisa: {
    page: page("5paisa"),
    also: ["5paisa"],
    login: { text: "A short form in OpenAlgo asks for your login, PIN and the code from your authenticator app (TOTP).", code: "your 5paisa login, PIN and the TOTP from your authenticator app." },
  },
  fivepaisaxts: { page: page("5paisa-xts"), also: ["5paisa XTS"], login: { text: SAVED_KEYS, code: '"saved_keys": "Login signs you in with one click using the keys you saved."' }, notes: XTS },
  flattrade: { page: page("flattrade"), notes: [{ text: "Enter an IP address for the API key. Flattrade approves the key before it works.", quote: "Primary IP is required" }] },
  fyers: {
    page: page("fyers"),
    notes: [
      { text: "Choose your API plan in OpenAlgo. Standard: 5 data requests a second and 50 a minute, and 100 symbols in the live stream. Prime: 10 a second, 500 a minute, and 5,000 symbols.", quote: "**100 on Standard** and **5,000 on Prime**" },
      { text: "Do not choose Prime without that subscription: Fyers blocks an account for the rest of the day after too many requests.", quote: "Fyers blocks an account for the rest of the day once it goes over the per-minute limit more than three times" },
    ],
  },
  groww: { page: page("groww"), login: { text: SAVED_KEYS, code: '"banner": "Login with Groww signs you in with one click using your saved API key' }, notes: [{ text: "The page asks you to enter your static IP address in the broker's portal.", quote: "Add/Update Static IP" }] },
  hdfcsecurities: {
    page: page("hdfc-securities"),
    notes: [
      { text: "A static IP address is mandatory.", quote: "A static IP address ready (mandatory as per the latest SEBI Circular; the app form asks for it)" },
      { text: "A new app is switched off. Activate it under My Apps before you use the keys.", quote: "Your created app will be deactivated by default." },
    ],
  },
  hdfcsky: {
    page: page("hdfc-sky"),
    notes: [
      { text: "A static IP address is mandatory.", quote: "A static IP address ready (mandatory as per the latest SEBI Circular" },
      { text: "A new app is switched off. Activate it under My Apps before you use the keys.", quote: "Your created app will be **deactivated by default**." },
    ],
  },
  ibulls: { page: page("indiabulls-securities"), also: ["Indiabulls Securities", "Indiabulls"], login: { text: SAVED_KEYS, code: '"saved_keys": "Login signs you in with one click using the keys you saved."' }, notes: XTS },
  iifl: { page: page("iifl-xts"), also: ["IIFL XTS"], login: { text: SAVED_KEYS, code: '"saved_keys": "Login signs you in with one click using the keys you saved."' }, notes: XTS },
  iiflcapital: { page: page("iifl-capital"), notes: [{ text: "A static IP address is needed. Calls from any other address are refused.", quote: "IIFL whitelists this IP and rejects API calls from anywhere else" }] },
  indmoney: {
    page: page("indmoney"),
    also: ["INDstocks"],
    login: { text: "A short form in OpenAlgo asks for your MPIN and a fresh code from your authenticator app (TOTP).", code: "your INDstocks MPIN and a fresh TOTP" },
    notes: [{ text: "Set up a static IP address and TOTP in the broker's portal. The setup key for TOTP is shown only once.", quote: "Configure Static IP" }],
  },
  jainamxts: { page: page("jainamxts"), also: ["Jainam"], login: { text: SAVED_KEYS, code: '"saved_keys": "Login signs you in with one click using the keys you saved."' }, notes: XTS },
  kotak: {
    page: page("kotak-securities"),
    also: ["Kotak Neo"],
    login: { text: "A short form in OpenAlgo asks for your registered mobile number, the code from your authenticator app (TOTP) and your MPIN.", code: "enter your registered mobile number, the TOTP from the Kotak Neo app and \" \"your MPIN." },
    notes: [{ text: "Register TOTP in the broker's API dashboard first.", quote: "Register TOTP Authentication" }],
  },
  motilal: {
    page: page("motilal-oswal"),
    also: ["MOFSL"],
    login: { text: "A short form in OpenAlgo asks for your user ID, password, date of birth and the code from your authenticator app (TOTP).", quote: "Clicking Connect opens the Motilal Oswal login form. It asks for four values" },
  },
  mstock: {
    page: page("mstock"),
    also: ["Mirae Asset"],
    login: { text: "A short form in OpenAlgo asks for your password and the code from your authenticator app (TOTP).", code: "enter your mStock password and TOTP." },
    notes: [{ text: "Create the API key as type B.", quote: "give API Type as Type B" }],
  },
  nubra: {
    page: page("nubra"),
    login: { text: "OpenAlgo has a code sent to your registered mobile number, and you enter it. The saved MPIN completes the login.", quote: "OpenAlgo sends an OTP to the registered mobile number and opens the OTP entry screen" },
    notes: [{ text: "You enter or change your static IP address in Nubra's own portal, not in OpenAlgo.", quote: "there is no API to register or change the IPs" }],
  },
  nuvama: { page: page("nuvama"), notes: [{ text: "Orders are accepted only from the static IP address of your app. It can be changed only once per calendar week.", quote: "the Primary IP can be changed only once per calendar week" }] },
  paytm: { page: page("paytm"), also: ["Paytm"], notes: [{ text: "For live prices also choose the Live Broadcast API when you create the app.", quote: "**Live Broadcast API** (optional, but recommended for real-time data)" }] },
  pocketful: { page: page("pocketful") },
  rmoney: { page: page("rmoney"), login: { text: SAVED_KEYS, code: '"saved_keys": "Login signs you in with one click using the keys you saved."' } },
  rupeezy: {
    page: page("rupeezy-vortex"),
    also: ["Vortex"],
    notes: [
      { text: "A static IP address is needed for orders.", quote: "which SEBI's retail algo trading framework requires for API order placement" },
      { text: "Enter your own client code as a whitelisted user when you create the app. Otherwise the login fails.", quote: "whitelisted when the application is created" },
    ],
  },
  sahi: {
    page: page("sahi"),
    login: { text: "A short form in OpenAlgo with one optional field: the code from your authenticator app if you have a TOTP key. Leave it blank for a Regular key.", quote: "opens a short form in OpenAlgo with one optional field, **TOTP code**" },
    notes: [
      { text: "A Regular key must be approved in the broker's API dashboard every trading day. A TOTP key needs no approval.", quote: "A Regular key is approved every trading day." },
      { text: "Orders are accepted only from your static IP address. Market data works without one. After you set it, it cannot be changed for 7 days.", quote: "The slot stays locked for 7 days after you set it" },
      { text: "A key of the type \"Market data\" cannot place orders.", quote: "key cannot place orders" },
    ],
  },
  samco: {
    page: page("samco"),
    login: { text: "One click. OpenAlgo signs in with the keys you saved and checks that your IP address is the registered one.", code: "One click signs you in with \" \"your saved keys and checks that this computer's internet address" },
    notes: [
      { text: "Orders are accepted only from the IP addresses that you registered.", quote: "order requests are accepted **only** from IPs you have whitelisted here" },
      { text: "You can have at most 5 apps, and an app cannot be deleted.", quote: "you can have up to **5 OAuth apps**" },
    ],
  },
  shoonya: { page: page("shoonya"), also: ["Finvasia"] },
  tradejini: {
    page: page("tradejini"),
    also: ["CubePlus"],
    login: { text: "A short form in OpenAlgo asks for your CubePlus login PIN (not the account password) and a code (TOTP or OTP).", quote: "Clicking Connect opens the TradeJini login form, which asks for a password and a 2FA code" },
    notes: [{ text: "The broker accepts requests only from the static IP address entered for your app.", quote: "Individual apps only accept requests from the static IP whitelisted against the app" }],
  },
  tradesmart: {
    page: page("tradesmart"),
    notes: [
      { text: "Set up TOTP first; API access needs it.", quote: "API access requires TOTP to be enabled." },
      { text: "You must log in from the static IP address that you registered.", quote: "your login IP must match the Primary Static IP you registered" },
    ],
  },
  upstox: { page: page("upstox") },
  wisdom: { page: page("wisdom-capital"), also: ["Wisdom Capital"], login: { text: SAVED_KEYS, code: '"saved_keys": "Login signs you in with one click using the keys you saved."' }, notes: [{ text: "The broker must approve the apps before the keys work.", quote: "wait for the apps to be **approved**" }] },
  zebu: { page: page("zebu"), also: ["MYNT"] },
  zerodha: { page: page("zerodha"), also: ["Kite"] },
};

/** Words that mark a broker with a login page of its own on its docs page. */
export const REDIRECT_LINE = "Register the **Redirect URL** shown on the page in your";

/** True for every broker. */
export const GENERAL: { text: string; page: string; quote: string; market?: "india" }[] = [
  { text: "OpenAlgo can save the keys of several brokers, but it is connected to one broker at a time.", page: "connect-brokers/broker-configuration.md", quote: "OpenAlgo can save keys for several brokers and connect to one broker at a time." },
  { text: "Open orders and positions stay with the old broker when you switch.", page: "connect-brokers/broker-configuration.md", quote: "Open orders and positions remain at the old broker" },
  { text: "Orders through an API of an Indian broker need a static IP address that is registered with the broker.", page: "static-ip.md", quote: "you still need a **static public IP** mapped with your broker", market: "india" },
  { text: "That a broker is in the list does not promise every function, such as history, live prices or an order type. Your account with the broker also counts.", page: "connect-brokers/brokers/README.md", quote: "Broker presence does not guarantee every exchange, history, streaming or order feature" },
];
