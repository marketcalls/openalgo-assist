# Login, session, broker, API errors

## Contents

1. Two logins
2. The broker login fails
3. It ends during the day or every morning
4. 403 and 401
5. Orders refused, prices fine: the fixed IP
6. Changing the broker
7. Forgotten password

## 1. Two logins

OpenAlgo has its own account (user name and password). The broker login is a second one. A person can be signed in to
OpenAlgo while the broker session has ended. Then pages open, but quotes, funds and orders fail. Ask which of the two is
missing before you explain anything.

## 2. The broker login fails

| What they see | Cause | Fix |
|---|---|---|
| Redirect error, "redirect URI mismatch" | The address in the broker's developer portal differs from the one in OpenAlgo | Copy the Redirect URL from **Broker Configuration** (`/broker/config`) and register exactly this. `localhost` and `127.0.0.1` are different, `http` and `https` as well, a slash at the end too |
| The login "was not started from OpenAlgo", or took too long | A bookmark, the back button, or more than ten minutes | Start again with **Login with** on the broker card |
| Keys saved in the page, but the old ones are used | `.env` still names this broker, and those keys come first | Move the broker out of `.env` as the page describes, then restart |
| The broker is not in the list | `VALID_BROKERS` in `.env` lacks it, or OpenAlgo is old | `get_supported_brokers(broker)`, then compare |
| Invalid key or secret at the broker | Wrong field, expired app, or the broker wants a combined value | Open the page of this broker: https://docs.openalgo.in/connect-brokers/brokers |
| One-time code refused | Clock of the phone or the server is wrong, or the code is old | Set the clock to automatic |

Page: https://docs.openalgo.in/connect-brokers/broker-configuration

## 3. It ends during the day or every morning

- **India:** the session ends once a day, by default at 03:00 India time (`SESSION_EXPIRY_TIME`). Logging in before
  trading each day is normal, and the rule of the brokers. Do not suggest a way around it.
- **Crypto:** the market has no close. Delta Exchange and CoinDCX use keys without a browser login. A crypto-only
  installation can switch the daily end off with `DISABLE_SESSION_EXPIRY`; the exchange page has the steps:
  https://docs.openalgo.in/crypto/exchanges
- **During the day:** **Log out** on one device ends the session on every device. So does a changed password, or a change to
  the keys of the connected broker. If nobody did that, the broker ended the session; its own page says when.
- A program that ran over night must sign in to the live feed again after the morning login.

## 4. 403 and 401

`Invalid openalgo apikey` has two causes, and the message does not say which:

1. No broker session. Check `/broker` first.
2. The key is wrong: a new key was made, there is a space at the end, or the key belongs to another OpenAlgo.

With the command line installed, `openalgo doctor` tells the two apart.

Other cases:

- **A 403 as plain text instead of JSON:** the IP address is blocked. See `/logs/security` from a computer that still gets
  in. Automatic blocking is off unless the owner switched it on.
- **401 on Greeks and some other endpoints** for a wrong key: same check as above.
- **A webhook with 401 or 403:** see [alerts-flow-sandbox.md](alerts-flow-sandbox.md).
- **OpenAlgo Desktop: "Sign in to OpenAlgo to use the API":** Desktop was started again. Sign in; until then it answers
  no program.

Codes: https://docs.openalgo.in/api-documentation/v1/http-status-codes

## 5. Orders refused, prices fine: the fixed IP

In India, brokers accept orders through an API only from a registered static IP address. Prices usually work without it;
that is why this fault looks strange.

1. Which public IP does the machine that runs OpenAlgo have? The hosting company shows it for a server; the broker's
   refusal sometimes names it. `127.0.0.1` and `192.168...` are not public addresses.
2. Is exactly this address registered in the broker's portal? A home connection often changes its address over night.
3. If it changes: a fixed address from the internet provider, or a small server.
4. A registered address can be changed at most once in a calendar week. Do not experiment with it. A second address
   may be registered as a reserve.

Page: https://docs.openalgo.in/installation-guidelines/static-ip

Crypto exchanges do something similar for another reason: the key can be tied to the IP addresses entered when it was
made. The fix is at the exchange, in the settings of the key.

Orders refused although the IP is right: read the reason in the order history of the broker's own app or website, or in the
**Orders** table at the bottom of `/trading`. The Order Book page of OpenAlgo shows only the status. Product, quantity, lot
size, price band and money are the usual ones; `openalgo-symbols-and-orders` helps with them.

## 6. Changing the broker

One broker at a time. OpenAlgo refuses the change while live automation runs: strategies, live OpenScript runs, scalping
protection. That is a protection. Stop them, look after open positions at the old broker, then change. Positions do not
move. After the change load the contract list of the new broker.

## 7. Forgotten password

- In the browser version: `/reset-password`, with the authenticator app or by e-mail. E-mail works only if a mail
  server was set up before. https://docs.openalgo.in/installation-guidelines/getting-started/forgot-password
- Desktop cannot recover it. A new password can be set, then the broker keys are entered again and the new API key goes
  into all tools. On its server build this is `sudo openalgo-ctl reset`.
- Never suggest editing the user table.
