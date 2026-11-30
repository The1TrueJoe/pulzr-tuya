# pulzr-tuya

Tuya Wi-Fi devices on [Pulzr](https://pulzr.net), driven on the LAN over Tuya's
local protocol, with no Tuya cloud in the path once a device has its key. A
codec library and the device types built on it, listed in
[community-ip-codecs](https://github.com/pulzar-net/community-ip-codecs).

| Type | Commands |
|---|---|
| [`types/plug`](types/plug) Smart plug | Sign In With Smart Life, Turn On, Turn Off, Status (on, and power, voltage and current when it meters) |
| [`types/light`](types/light) Smart light | Sign In With Smart Life, Turn On, Turn Off, Status, Brightness, White Temperature, Colour |

## The library

A type's codec takes only the modules it needs, so a plug carries the plug
and the protocol, not the light:

```js
var run = require('tuya/run');
var plug = require('tuya/plug');
var smartlife = require('tuya/smartlife');
var COMMANDS = Object.assign({ 'tuya.signin': smartlife.signIn }, plug.commands);
function encodeDownlink(input) { return run.encode(input, COMMANDS); }
```

with the library named in its `device.json`:

```json
"libraries": {"tuya": {"repo": "The1TrueJoe/pulzr-tuya", "ref": "v1.0.0"}}
```

| Module | What it does |
|---|---|
| `tuya/run` | Runs a table of commands as Pulzr runs an IP codec: each request a step, replayed from the start with the answers so far |
| `tuya/local` | Protocol 3.3 frames (AES-128-ECB with the device's local key, CRC-32), the device's login, a query and a control, each one `ip.tcp` request the gateway makes to port 6668 |
| `tuya/smartlife` | The local key from the owner's Smart Life account: their User Code, a QR they scan, then the account's devices, as Home Assistant's Tuya integration signs in. Pulzr makes these requests itself, only to the hosts `device.json` lists in `cloud.hosts` |
| `tuya/plug` | Data points 1 (relay), 17 to 20 (energy, current, power, voltage) |
| `tuya/light` | Both numberings in the field: v2 (20 to 24) and v1 (1 to 5), learned from the light's first answer and remembered |

A new kind of device is one module beside `plug` and `light` that exports its
`commands`, and a type under `types/` that requires it.

Crypto is Pulzr's codec runtime's (`pulzr.encrypt`, `pulzr.hmac`, `pulzr.md5`,
`pulzr.crc`), so a 120-device Smart Life account opens in a few milliseconds.

## Adding a device

1. Pair it in the Smart Life app as usual, named as it will be in Pulzr.
2. On its gateway, Devices on LAN, **Add as Device**, the type, the same name.
   Reserve its address so the codec keeps finding it.
3. Pulzr opens **Sign In With Smart Life**: the User Code from the app (Me,
   Settings, Account and Security, User Code), then scan the QR with the app and
   confirm on the phone. The account's device of this one's name becomes its
   login (its Tuya id and local key), sealed by Pulzr; nothing shows the key.
   Pairing the device again changes its key: sign in again.

## Protocol 3.4 and 3.5

They negotiate a session key inside one connection (the device's nonce, an
HMAC back, then the command), which one `ip.tcp` request cannot carry. A device
on those versions is told so rather than guessed at. It needs the gateway to
hold one connection across several sends, which is a request to Pulzr for the
codec runtime and the gateway, not a change here.

## Testing

```sh
node tools/examples.js                 # writes types/*/examples from made-up keys
pulzr-codec test types/plug tuya=.     # runs them in Pulzr's codec runtime
pulzr-codec test types/light tuya=.
```

[`pulzr-codec`](https://github.com/pulzar-net/pulzr-codec/releases) is the
runtime Pulzr runs codecs in, one binary for Linux, macOS and Windows;
`tuya=.` takes the library from this checkout instead of the tag `device.json`
names. CI runs the same, and Pulzr runs the examples again when a listing is
imported.

Each example is a command and the device's answers to it:
`{"fn": "encodeDownlink", "input": {"ip": {...}}, "expect": {...}}`, where
`expect` states only what matters.

## Releasing

Tag `vX.Y.Z`, and set each type's `device.json` `libraries.tuya.ref` to that tag
in the same commit. The listing in community-ip-codecs names the tag and its
commit; Pulzr keeps the commit, so a moved tag changes nothing already in use.

## License

MIT, except `logo.svg`, which is Tuya's own logo, used to name the devices
this drives. Tuya and Smart Life are Tuya Inc.'s trademarks; this project is
not affiliated with Tuya.
