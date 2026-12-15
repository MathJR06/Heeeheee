// Phone actions Jarvis can take.
//
// Every tool here is something the iPhone Shortcut can actually do. When Claude
// calls one, the server turns it into a small "action" object that the Jarvis
// Shortcut runs on the phone:
//
//   { do: "open_url",     url: "spotify:" }
//   { do: "run_shortcut", name: "Jarvis Alarm", input: "{...json...}" }
//   { do: "copy",         text: "..." }
//
// To give Jarvis a new power: build a helper Shortcut on the phone, then add a
// tool below that maps to it with `helper("Your Shortcut Name")`.

const helper = (name) => (input) => ({
  do: "run_shortcut",
  name,
  input: JSON.stringify(input),
});

// Apps that can be opened by URL scheme. Add your own; the key is what Claude
// sends, lower-cased.
const APP_SCHEMES = {
  spotify: "spotify:",
  music: "music:",
  "apple music": "music:",
  podcasts: "podcasts:",
  youtube: "youtube:",
  instagram: "instagram:",
  whatsapp: "whatsapp:",
  messenger: "fb-messenger:",
  facebook: "fb:",
  snapchat: "snapchat:",
  tiktok: "snssdk1233:",
  twitter: "twitter:",
  x: "twitter:",
  reddit: "reddit:",
  netflix: "nflx:",
  maps: "maps:",
  "google maps": "comgooglemaps:",
  safari: "x-web-search:",
  mail: "message:",
  gmail: "googlegmail:",
  calendar: "calshow:",
  photos: "photos-redirect:",
  camera: "camera:",
  settings: "App-prefs:",
  notes: "mobilenotes:",
  reminders: "x-apple-reminderkit:",
  clock: "clock-alarm:",
  shortcuts: "shortcuts:",
  "app store": "itms-apps:",
  wallet: "shoebox:",
  health: "x-apple-health:",
  files: "shareddocuments:",
  facetime: "facetime:",
  phone: "mobilephone:",
  messages: "sms:",
  chatgpt: "chatgpt:",
  claude: "claude:",
};

const enc = encodeURIComponent;

/** @type {Array<{tool: import("@anthropic-ai/sdk").default.Tool, toAction: (input: any) => object}>} */
export const ACTIONS = [
  {
    tool: {
      name: "open_app",
      description:
        "Open an app on the iPhone. Known apps: " + Object.keys(APP_SCHEMES).join(", ") + ".",
      input_schema: {
        type: "object",
        properties: { app: { type: "string", description: "App name, e.g. 'spotify'" } },
        required: ["app"],
        additionalProperties: false,
      },
    },
    toAction: ({ app }) => {
      const scheme = APP_SCHEMES[String(app).toLowerCase().trim()];
      if (!scheme) throw new Error(`I don't know how to open "${app}" yet.`);
      return { do: "open_url", url: scheme };
    },
  },
  {
    tool: {
      name: "open_url",
      description:
        "Open any URL on the phone: a website, or an app deep link such as tel:, sms:, facetime:, mailto:, maps:.",
      input_schema: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
        additionalProperties: false,
      },
    },
    toAction: ({ url }) => ({ do: "open_url", url }),
  },
  {
    tool: {
      name: "navigate",
      description: "Start turn-by-turn directions in Apple Maps.",
      input_schema: {
        type: "object",
        properties: {
          destination: { type: "string" },
          mode: { type: "string", enum: ["driving", "walking", "transit", "cycling"] },
        },
        required: ["destination", "mode"],
        additionalProperties: false,
      },
    },
    toAction: ({ destination, mode }) => {
      const flag = { driving: "d", walking: "w", transit: "r", cycling: "c" }[mode] ?? "d";
      return { do: "open_url", url: `maps://?daddr=${enc(destination)}&dirflg=${flag}` };
    },
  },
  {
    tool: {
      name: "web_open",
      description: "Show a Google search results page on the phone screen.",
      input_schema: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
        additionalProperties: false,
      },
    },
    toAction: ({ query }) => ({ do: "open_url", url: `https://www.google.com/search?q=${enc(query)}` }),
  },
  {
    tool: {
      name: "call",
      description: "Phone call or FaceTime someone. 'who' is a contact name or a phone number.",
      input_schema: {
        type: "object",
        properties: {
          who: { type: "string" },
          facetime: { type: "boolean", description: "true for a FaceTime video call" },
        },
        required: ["who", "facetime"],
        additionalProperties: false,
      },
    },
    toAction: helper("Jarvis Call"),
  },
  {
    tool: {
      name: "send_message",
      description: "Send an iMessage/SMS. 'to' is a contact name or a phone number.",
      input_schema: {
        type: "object",
        properties: { to: { type: "string" }, text: { type: "string" } },
        required: ["to", "text"],
        additionalProperties: false,
      },
    },
    toAction: helper("Jarvis Message"),
  },
  {
    tool: {
      name: "set_alarm",
      description: "Create and turn on an alarm in the Clock app.",
      input_schema: {
        type: "object",
        properties: {
          time: { type: "string", description: "24-hour HH:MM" },
          label: { type: "string" },
        },
        required: ["time", "label"],
        additionalProperties: false,
      },
    },
    toAction: helper("Jarvis Alarm"),
  },
  {
    tool: {
      name: "start_timer",
      description: "Start a countdown timer.",
      input_schema: {
        type: "object",
        properties: { minutes: { type: "number" } },
        required: ["minutes"],
        additionalProperties: false,
      },
    },
    toAction: helper("Jarvis Timer"),
  },
  {
    tool: {
      name: "add_reminder",
      description: "Add a reminder, optionally at a date/time.",
      input_schema: {
        type: "object",
        properties: {
          title: { type: "string" },
          due: { type: "string", description: "ISO 8601 local date-time, or empty string for none" },
        },
        required: ["title", "due"],
        additionalProperties: false,
      },
    },
    toAction: helper("Jarvis Reminder"),
  },
  {
    tool: {
      name: "add_calendar_event",
      description: "Create a calendar event.",
      input_schema: {
        type: "object",
        properties: {
          title: { type: "string" },
          start: { type: "string", description: "ISO 8601 local date-time" },
          end: { type: "string", description: "ISO 8601 local date-time" },
          location: { type: "string" },
        },
        required: ["title", "start", "end", "location"],
        additionalProperties: false,
      },
    },
    toAction: helper("Jarvis Event"),
  },
  {
    tool: {
      name: "create_note",
      description: "Save a note in Apple Notes.",
      input_schema: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
        additionalProperties: false,
      },
    },
    toAction: helper("Jarvis Note"),
  },
  {
    tool: {
      name: "music",
      description: "Control music playback, or search for and play a song, artist or playlist.",
      input_schema: {
        type: "object",
        properties: {
          command: { type: "string", enum: ["play", "pause", "next", "previous", "search_and_play"] },
          query: { type: "string", description: "What to play, for search_and_play; else empty" },
        },
        required: ["command", "query"],
        additionalProperties: false,
      },
    },
    toAction: helper("Jarvis Music"),
  },
  {
    tool: {
      name: "phone_setting",
      description:
        "Change a phone setting. setting = wifi | bluetooth | flashlight | dark_mode | low_power | do_not_disturb (value 'on'/'off'), or brightness | volume (value '0'-'100').",
      input_schema: {
        type: "object",
        properties: {
          setting: {
            type: "string",
            enum: [
              "wifi",
              "bluetooth",
              "flashlight",
              "dark_mode",
              "low_power",
              "do_not_disturb",
              "brightness",
              "volume",
            ],
          },
          value: { type: "string" },
        },
        required: ["setting", "value"],
        additionalProperties: false,
      },
    },
    toAction: helper("Jarvis Setting"),
  },
  {
    tool: {
      name: "copy_to_clipboard",
      description: "Put text on the phone's clipboard.",
      input_schema: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
        additionalProperties: false,
      },
    },
    toAction: ({ text }) => ({ do: "copy", text }),
  },
];

export const PHONE_TOOLS = ACTIONS.map((a) => ({ ...a.tool, strict: true }));
const BY_NAME = Object.fromEntries(ACTIONS.map((a) => [a.tool.name, a]));

/** Turn a tool call into a phone action. Throws if it can't be done. */
export function toPhoneAction(name, input) {
  const entry = BY_NAME[name];
  if (!entry) throw new Error(`Unknown tool ${name}`);
  return entry.toAction(input);
}
