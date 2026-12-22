# asides for Diri

Your [asides](https://asides.mihaicristian.dev) in a tab beside your [Diri](https://diri.sh) chats.
Read them with their pins and screenshots, and send one to the chat next to it.

![A Diri chat on the left. Beside it, an aside: a screenshot of a checkout page with three pins, and what was said about them](docs/tab.png)

## Install

1. Install [asides](https://asides.mihaicristian.dev/#install), 2.2.1 or later.
2. In Diri, open **Settings › Plugins**, add `mihaicristianfarcas/diri-asides`, and allow it.

Diri can't add plugins in a release yet. Until it can, build it from
[the pull request](https://github.com/cristicretu/diri/pull/1655) that brings them.

## Use

- **Send** goes to the chat beside the tab, with the screenshots where you took them. Click the
  chat's name to pick another one, or an agent in a terminal.
- **New aside** freezes the screen, as `⌃⌥Space` does (`Ctrl+Alt+Space` on Windows and Linux). An
  aside you keep in History opens in the tab.
- **Open asides** opens the asides window, where you edit and delete them and change settings.
- The arrow keys go through the list. `Esc` goes back to it in a narrow tab.

Agents get asides' [tools](https://github.com/mihaicristianfarcas/asides/blob/main/guide/using.md#for-your-agents-optional)
and two skills:

- `/asides:read` does what your last aside asks.
- `/asides:check` looks again at each pin after a change.

## What it's allowed to do

| Permission | Why |
|---|---|
| Run asides | To list your asides, freeze the screen, and send to an agent in a terminal |
| Read `~/.asides/history` | To show what each aside says and its screenshots |
| Read your conversations | To list your chats by name. It doesn't read their messages |
| Send messages to your agents | To send an aside, only when you press **Send** |
| Open web pages when you click | To open asides' website if it isn't installed |
| Give your agents instructions | The two skills |

Nothing leaves your computer, except in the message you send to your agent.

## Change it

```sh
git clone https://github.com/mihaicristianfarcas/diri-asides
diri-odin --plugin add ./diri-asides
```

Diri then runs it from that folder and picks up each change. In a terminal inside Diri, `"$DIRI_CLI"`
is the program that's running.

## License

[MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), as you like.
