# Jarvis: a Claude voice assistant for iPhone

Say **"Hey Siri, Jarvis"** (or double-tap the back of the phone), speak, and Jarvis
answers out loud and does things on the phone: opens apps, texts and calls people,
sets alarms and timers, adds reminders and events, plays music, changes settings
and looks things up on the web.

```
 iPhone (Shortcuts)                         Your server (Node)            Claude
 ┌─────────────────────┐   text + context   ┌──────────────────┐  tools   ┌────────┐
 │ Dictate → POST ─────┼──────────────────▶ │ server.mjs       │ ◀──────▶ │ Opus   │
 │ Speak ◀─ actions ◀──┼─────────────────── │ actions.mjs      │          │ 5.5    │
 │ Run helper shortcuts│ speech + actions   └──────────────────┘          └────────┘
 └─────────────────────┘
```

**How much of the phone Jarvis can control.** Apple gives no app full control of an
iPhone. Jarvis can do whatever **Shortcuts** can do, which covers a lot. It can't
read your notifications, read other apps' screens, tap buttons inside apps, or
answer to its own wake word. "Hey Siri, Jarvis" is the closest you get to a wake word.

---

## 1. Run the brain (server)

```bash
cd jarvis/server
npm install
ant auth login                      # or: export ANTHROPIC_API_KEY=sk-ant-...
export JARVIS_TOKEN=$(openssl rand -hex 24)   # the password the phone uses
echo $JARVIS_TOKEN                  # copy this, the Shortcut needs it
npm start                           # → Jarvis listening on :8787
```

| Env var | Default | What it does |
|---|---|---|
| `JARVIS_TOKEN` | required | Shared secret. The phone sends it as `Authorization: Bearer …` |
| `JARVIS_MODEL` | `claude-opus-5-5` | Set `claude-haiku-5-5` for faster, cheaper replies |
| `JARVIS_EFFORT` | `low` | `low` / `medium` / `high`. Higher is smarter but slower |
| `JARVIS_FAST` | off | `1` turns on Opus fast mode: quicker replies at twice the price |
| `PORT` | `8787` | |

On a server, set the API key as an environment variable (`ANTHROPIC_API_KEY`).
`ant auth login` only works on a machine where you can open a browser.

The phone needs a public **HTTPS** URL for the server. Pick one:

- **Quickest, on your own Mac or PC:** `cloudflared tunnel --url http://localhost:8787`
  prints an `https://….trycloudflare.com` URL. Jarvis only works while that computer is on.
- **Always on:** deploy `jarvis/server` to Railway, Render or Fly.io as a Node service
  (start command `npm start`). Set `ANTHROPIC_API_KEY` and `JARVIS_TOKEN` there.
  Avoid free tiers that put the server to sleep: waking it takes about 30 seconds,
  which is far too slow for a voice assistant.

Check it works:

```bash
curl -s https://YOUR-URL/jarvis -H "Authorization: Bearer $JARVIS_TOKEN" \
  -d '{"text":"set an alarm for 7:30 called gym"}'
# {"speech":"Alarm set for 7:30.","actions":[{"do":"run_shortcut","name":"Jarvis Alarm",...}],...}
```

---

## 2. Build the "Jarvis" Shortcut on the iPhone

Open **Shortcuts → +**, name it **Jarvis**, and add these actions in order.
Tap a field and choose **Select Variable** to use the output of an earlier action.

1. **Dictate Text** (Stop Listening: *After Pause*)
2. **Current Date** → **Format Date** (Date Format: *ISO 8601*, Include Time: on)
3. **Get Battery Level**
4. *(optional)* **Get Current Location** → **Get Details of Locations** (*City*)
5. **Get Contents of URL**
   - URL: `https://YOUR-URL/jarvis`
   - Method: **POST**
   - Headers: `Authorization` = `Bearer YOUR_TOKEN`
   - Request Body: **JSON**, with these fields:
     - `text` (Text) = *Dictated Text*
     - `session` (Text) = *Shortcut Input*
     - `now` (Text) = *Formatted Date*
     - `battery` (Text) = *Battery Level*
     - `location` (Text) = *City* (only if you did step 4)
6. **Set Variable** `Reply` = *Contents of URL*
7. **Get Dictionary Value** `speech` from *Reply* → **Speak Text** (Wait Until Finished: on)
8. **Get Dictionary Value** `actions` from *Reply* → **Repeat with Each**, and inside the loop:
   - **Get Dictionary Value** `do` from *Repeat Item* → **Set Variable** `Do`
   - **If** *Do* **is** `open_url`
     - **Get Dictionary Value** `url` from *Repeat Item* → **Open URLs**
   - **End If**
   - **If** *Do* **is** `run_shortcut`
     - **Get Dictionary Value** `name` from *Repeat Item* → **Set Variable** `Helper`
     - **Get Dictionary Value** `input` from *Repeat Item*
     - **Run Shortcut**: tap the shortcut name, choose **Select Variable → Helper**, Input = *Dictionary Value*
   - **End If**
   - **If** *Do* **is** `copy`
     - **Get Dictionary Value** `text` from *Repeat Item* → **Copy to Clipboard**
   - **End If**
9. **Get Dictionary Value** `listen` from *Reply* → **If** *Dictionary Value* **has any value**
   - **Get Dictionary Value** `session` from *Reply*
   - **Run Shortcut** *Jarvis* with Input = *Dictionary Value*. This listens for your
     answer and keeps the conversation going.
   - **End If**

In the shortcut's **ⓘ Details**, turn on **Receive input** (Text). Under
*If there's no input*, choose **Continue**.

> If your iOS version won't let you put a variable in **Run Shortcut**, use one
> `If Helper is "Jarvis Alarm" → Run Shortcut Jarvis Alarm` block per helper instead.

### Ways to start Jarvis

- **Siri:** "Hey Siri, Jarvis". Siri runs any shortcut by its name.
- **Back Tap** (good on an iPhone 14, which has no Action Button): Settings → Accessibility →
  Touch → Back Tap → Double Tap → **Jarvis**
- A Home Screen icon, or a Control Center control (iOS 18+).

---

## 3. Build the helper Shortcuts

Each helper receives a small JSON object. Start every helper with
**Get Dictionary from** *Shortcut Input*, then use **Get Dictionary Value** to read
its fields. Turn on **Receive input** in each helper's Details. Name each helper
**exactly** as shown in the table, because the server calls them by name. Build only the ones you want;
if one is missing, that command fails and the rest of Jarvis keeps working.

| Shortcut name | Input | Actions to add |
|---|---|---|
| **Jarvis Alarm** | `time` ("07:30"), `label` | **Create Alarm** at *time*, label *label* |
| **Jarvis Timer** | `minutes` | **Start Timer** for *minutes* minutes |
| **Jarvis Message** | `to`, `text` | **Find Contacts** where Name contains *to* → **Get First Item** → **Send Message** *text* to it. Turn off *Show When Run* if you want it to send without asking |
| **Jarvis Call** | `who`, `facetime` | **Find Contacts** where Name contains *who* → **Get First Item** → If *facetime* is true, **FaceTime** it; otherwise **Call** it |
| **Jarvis Reminder** | `title`, `due` | **Add New Reminder** *title*; if *due* has any value, set the alert to *due* |
| **Jarvis Event** | `title`, `start`, `end`, `location` | **Add New Event** with those fields |
| **Jarvis Note** | `text` | **Create Note** with *text* |
| **Jarvis Music** | `command`, `query` | If *command* is `play`, **Play/Pause** set to *Play*. `pause`: **Play/Pause** set to *Pause*. `next`: **Skip Forward**. `previous`: **Skip Back**. `search_and_play`: **Find Music** where Title contains *query* → **Play Music** (Spotify users: **Open URLs** `spotify:search:`*query*) |
| **Jarvis Setting** | `setting`, `value` | One **If** per setting. `wifi`: **Set Wi-Fi**. `bluetooth`: **Set Bluetooth**. `flashlight`: **Set Torch**. `dark_mode`: **Set Appearance**. `low_power`: **Set Low Power Mode**. `do_not_disturb`: **Set Focus**. Inside each, add a nested **If** *value* is `on` to choose between on and off. `brightness`: **Set Brightness** to *value* %. `volume`: **Set Volume** to *value* % |

iOS quirk: *Set Wi-Fi* and *Set Bluetooth* turned "off" only disconnect until
tomorrow, the same as Control Center does.

The first time each action runs, iOS asks for permission. Choose **Always Allow**.
Actions that touch personal data (messages, contacts, calendar) only run while the
phone is unlocked.

---

## 4. Teach Jarvis new tricks

1. Build a helper Shortcut, for example **Jarvis Lights**, using **Control Home** or
   **Set Scene**.
2. Add a tool to `server/actions.mjs`:

```js
{
  tool: {
    name: "lights",
    description: "Turn the living room lights on or off.",
    input_schema: {
      type: "object",
      properties: { on: { type: "boolean" } },
      required: ["on"],
      additionalProperties: false,
    },
  },
  toAction: helper("Jarvis Lights"),
},
```

3. Restart the server. Claude decides when to use the new tool.

To open more apps by name, add their URL schemes to `APP_SCHEMES` in the same file.

---

## Privacy and cost

- Everything you say to Jarvis is sent to your server and to Claude. Conversations are
  kept in the server's memory for 15 minutes and are never written to disk.
- The server can't push commands to your phone. Actions only arrive as the reply to a
  request the phone makes. Still, anyone who has your `JARVIS_TOKEN` can spend your
  Claude credits, so keep it secret and change it if it leaks.
- With Opus 5.5 at low effort, a command costs roughly 1 to 3 cents; the repeated
  system prompt is cached to keep this down. Set `JARVIS_MODEL=claude-haiku-5-5`
  for the cheapest and fastest option.
