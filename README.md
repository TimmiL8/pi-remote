# 🍉 Pi Remote

Control your PC from your phone. The site runs on the Raspberry Pi and talks to the PC over SSH.

Open it at **http://192.168.1.73:8080**.

## Project structure

```
pi-remote/
├── src/
│   ├── client/                 React app (what you see on the phone)
│   │   ├── main.tsx            entry point
│   │   ├── App.tsx / App.css   login check, header, tabs
│   │   ├── api.ts              all calls to the backend
│   │   ├── components/         one .tsx + .css per screen part
│   │   │   ├── Login           password screen
│   │   │   ├── Shortcuts       button grid
│   │   │   ├── StatusBar       PC online/offline, Pi stats
│   │   │   └── Terminal        the Console tab
│   │   └── styles/global.css   colors and page layout
│   │
│   ├── server/                 Express backend (runs on the Pi)
│   │   ├── index.ts            entry point: wires up routes
│   │   ├── config.ts           all settings (IPs, MAC, password…)
│   │   ├── shortcuts.ts        ⭐ your buttons — edit this to add more
│   │   ├── routes/             API endpoints (/api/…)
│   │   └── lib/                the actual work: auth, SSH, Wake-on-LAN, terminal, status
│   │
│   └── shared/types.ts         types used by both client and server
│
├── scripts/deploy.sh           build + copy to the Pi + restart
├── .env                        your local password/secret (hidden file, not in git)
├── .env.example                template for .env
└── dist/                       build output — generated, never edit
```

## Commands

| Command          | What it does                                             |
| ---------------- | -------------------------------------------------------- |
| `npm run dev`    | Run locally with live reload (open the URL Vite prints)  |
| `npm run build`  | Type-check and build into `dist/`                        |
| `npm run deploy` | Build, copy to the Pi, restart the app there             |

## Adding a button

Add an entry to `src/server/shortcuts.ts`, then run `npm run deploy`:

```ts
{
  id: "firefox",
  label: "Open Firefox",
  icon: "🦊",
  run: ssh("DISPLAY=:0 setsid firefox >/dev/null 2>&1 &"),
},
```

## Settings and secrets

- **Locally:** `.env` in the project root (use `ls -a` to see it).
- **On the Pi:** `/etc/pi-remote.env` holds the password and secret; the other settings are in
  `/etc/systemd/system/pi-remote.service`. After changing either, run `sudo systemctl restart pi-remote` on the Pi.

## Why are the built files named like `index-L1nMvhk7.js`?

The random part is a fingerprint of the file's contents. When you deploy a change, the name changes,
so your phone downloads the new version instead of showing an old cached one.
