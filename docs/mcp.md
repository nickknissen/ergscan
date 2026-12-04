# Ask an agent about your workouts (MCP)

[← Back to README](../README.md)

n:ergsnap includes a small [MCP](https://modelcontextprotocol.io) server that
lets an AI agent, such as Claude Code, read your saved workouts. It needs
[private sync](private-sync.md).

The MCP server runs on your computer and links to your history like a new
phone or tablet. It downloads the encrypted history and decrypts it on your
computer, so the sync server still only stores and sends data it cannot read.
What the agent asks for does leave your computer: the tools' answers become
part of the agent's conversation, and are sent to whoever runs the agent's
model.

## Set it up

You need Node.js 20.19 or later. The server is published on npm as
[`@nickknissen/n-ergsnap-mcp`](https://www.npmjs.com/package/@nickknissen/n-ergsnap-mcp),
so `npx` runs it without installing anything else.

1. Link your computer, with the address of your n:ergsnap deployment:

   ```sh
   npx -y @nickknissen/n-ergsnap-mcp link --server https://n-ergsnap.example
   ```

   It shows a QR code and a link, valid for five minutes.
2. On a device that already syncs, scan the QR code with the camera. You can
   also open **Settings → Private sync**, paste the link and choose
   **Approve new device**.
3. Add the server to your agent. In Claude Code:

   ```sh
   claude mcp add n-ergsnap -e TZ=Europe/Copenhagen -- npx -y @nickknissen/n-ergsnap-mcp
   ```

   `TZ` sets the time zone for workout times and for the days you ask about.
   It is only needed when the computer uses a different time zone from you.

Then ask, for example, "How did my rowing go this week?".

The key to your history is saved in `~/.config/n-ergsnap-mcp/device.json`,
readable only by you. Set `N_ERGSNAP_MCP_DEVICE` to keep it elsewhere.

## Tools

Both tools only read. They never change your history.

| Tool | What it returns |
| --- | --- |
| `list_workouts` | Workouts, newest first, optionally between two days: time, distance, pace per 500 m, watts, stroke rate, heart rate, drag factor, feeling and notes |
| `get_workout` | One workout with every split or interval, rest included, and each split's highest heart rate when you added a watch recording. Optionally the watch heart rate averaged over windows of a chosen length |

Each call downloads the history again if it has changed, so workouts you
save on your phone show up straight away.

## Unlink

```sh
npx -y @nickknissen/n-ergsnap-mcp unlink
```

This removes your computer from your linked devices and deletes the key file.
Removing it under **Settings → Private sync → Show linked devices** on
another device also works. The tools then report that the computer is no
longer linked.

## Develop and publish

From a checkout, `node mcp/n-ergsnap-mcp.mjs` runs the TypeScript source
directly through tsx, with the same commands, e.g.
`node mcp/n-ergsnap-mcp.mjs link --server http://localhost:5173`.

The npm package lives in `mcp/package.json`. `npm run mcp:build` bundles the
MCP server and the app code it uses into `mcp/dist/n-ergsnap-mcp.js`. Its
dependencies stay external, and the build fails if the bundle imports a package
that `mcp/package.json` does not list. To release, bump the version in
`mcp/package.json`, then run `npm publish --access public` in `mcp/`, which
builds first.
