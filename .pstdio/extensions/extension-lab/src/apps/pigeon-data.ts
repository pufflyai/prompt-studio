export interface PigeonThread {
  id: string;
  sender: string;
  subject: string;
  preview: string;
  time: string;
  body: readonly string[];
  unread?: boolean;
  starred?: boolean;
}

const featured: readonly PigeonThread[] = [
  {
    id: "launch-notes",
    sender: "Maya Chen",
    subject: "Launch notes for Friday",
    preview: "I pulled the final screenshots into the brief and tightened the opening.",
    time: "10:42",
    unread: true,
    starred: true,
    body: [
      "Hey team,",
      "I pulled the final screenshots into the brief and tightened the opening section. The only open item is the mobile crop.",
      "Can someone give it one last read before 15:00?",
      "Maya",
    ],
  },
  {
    id: "build-green",
    sender: "Build Bot",
    subject: "Main is green again",
    preview: "All 412 checks passed on the latest commit.",
    time: "09:18",
    unread: true,
    body: ["All 412 checks passed on the latest commit.", "Total time: 8m 14s. No flaky tests detected."],
  },
  {
    id: "studio-visit",
    sender: "Lena Ortiz",
    subject: "Studio visit next week",
    preview: "Thursday afternoon works well for us. Come by any time after 14:00.",
    time: "Yesterday",
    body: [
      "Hi Ari,",
      "Thursday afternoon works well for us. Come by any time after 14:00 and we can walk through the new space.",
      "See you then,",
      "Lena",
    ],
  },
  {
    id: "receipt",
    sender: "Paper & Co.",
    subject: "Your receipt #1842",
    preview: "Thanks for your order. Your parcel is on the way.",
    time: "Tue",
    body: ["Thanks for your order.", "Your parcel is on the way and should arrive in two business days."],
  },
  {
    id: "weekend",
    sender: "Jon Bell",
    subject: "Weekend route",
    preview: "The coastal train leaves at 08:06, so we can be at the trail before ten.",
    time: "Mon",
    starred: true,
    body: [
      "The coastal train leaves at 08:06. If we take that one, we can be at the trail before ten.",
      "I will bring coffee.",
    ],
  },
];

const today: readonly PigeonThread[] = [
  {
    id: "digest",
    sender: "Noah Kim",
    subject: "Digest email: two directions",
    preview: "Both attached. I prefer the second one, it reads better on a phone.",
    time: "08:57",
    unread: true,
    body: [
      "Hi Ari,",
      "Both directions are ready. The first keeps the big picture at the top. The second starts with three short headlines and puts the picture below.",
      "I prefer the second one. It reads better on a phone, and people can tell in a few seconds whether anything is for them.",
      "Which one should I finish?",
      "Noah",
    ],
  },
  {
    id: "cold-start",
    sender: "Iris Bell",
    subject: "Re: Cold start numbers",
    preview: "Down to 1.8 s on the slow laptop. Fonts are the last 300 ms.",
    time: "08:31",
    unread: true,
    body: [
      "Down to 1.8 s on the slow laptop, from 3.2 s last week.",
      "Fonts are the last 300 ms. If we load the regular weight first and the others later, nobody will notice the switch.",
      "I will try that today.",
    ],
  },
];

const earlier: readonly PigeonThread[] = [
  {
    id: "review-moved",
    sender: "Calendar",
    subject: "Design review moved to 14:30",
    preview: "Maya Chen changed the time. Room Fjord, 45 minutes.",
    time: "Yesterday",
    body: ["Maya Chen moved Design review to 14:30.", "Room Fjord, 45 minutes. Noah Kim and Iris Bell have accepted."],
  },
  {
    id: "upgrade-guide",
    sender: "Alex Stone",
    subject: "Upgrade guide, first draft",
    preview: "The migration steps are done. Could you check the section about saved filters?",
    time: "Yesterday",
    starred: true,
    body: [
      "The migration steps are done and I tested them on two old projects.",
      "Could you check the section about saved filters? I am not sure we should explain the old format at all.",
      "Alex",
    ],
  },
  {
    id: "workshop-photos",
    sender: "Lena Ortiz",
    subject: "Photos from the workshop",
    preview: "Here are the forty best ones. Use whatever you like.",
    time: "Tue",
    body: [
      "Here are the forty best ones. Use whatever you like.",
      "The ones by the window came out especially well.",
      "Lena",
    ],
  },
  {
    id: "rail-tickets",
    sender: "Tidewater Rail",
    subject: "Your tickets for Saturday",
    preview: "Coach 4, seats 21 and 22. Show the code at the gate.",
    time: "Mon",
    body: ["Coach 4, seats 21 and 22.", "Departure 08:06, arrival 09:41. Show the code in the app at the gate."],
  },
  {
    id: "lunch",
    sender: "Noah Kim",
    subject: "Lunch on Wednesday?",
    preview: "The new ramen place finally opened next to the studio.",
    time: "Mon",
    body: ["The new ramen place finally opened next to the studio. Wednesday at 12:15?"],
  },
  {
    id: "interviews",
    sender: "Iris Bell",
    subject: "Notes from the user interviews",
    preview: "Six people, three clear patterns. The short version is on page one.",
    time: "Dec 20",
    body: [
      "Six people, three clear patterns. The short version is on page one.",
      "Everyone looked for search in the same place, and it is not where we put it.",
      "Iris",
    ],
  },
  {
    id: "december-invoice",
    sender: "Tidal Hosting",
    subject: "Invoice for December",
    preview: "Your invoice is ready. The amount is charged on January 2.",
    time: "Dec 19",
    body: ["Your invoice is ready.", "The amount is charged on January 2. You do not need to do anything."],
  },
  {
    id: "offsite",
    sender: "Maya Chen",
    subject: "Offsite agenda",
    preview: "I kept the second afternoon open on purpose. Tell me if you want to run a session.",
    time: "Dec 18",
    body: [
      "The agenda is ready. I kept the second afternoon open on purpose.",
      "Tell me if you want to run a session. Forty minutes is plenty.",
      "Maya",
    ],
  },
  {
    id: "trail-map",
    sender: "Jon Bell",
    subject: "Trail map",
    preview: "The northern loop is about 14 km. We should start early.",
    time: "Dec 17",
    body: [
      "The northern loop is about 14 km, with one steep part near the end.",
      "We should start early. It gets dark by four.",
    ],
  },
  {
    id: "welcome-noah",
    sender: "Alex Stone",
    subject: "Welcome to the team, Noah",
    preview: "Please say hello, and share one thing you wish you had known in your first week.",
    time: "Dec 16",
    body: [
      "Noah joins the design team today.",
      "Please say hello, and share one thing you wish you had known in your first week.",
    ],
  },
  {
    id: "notebooks",
    sender: "Paper & Co.",
    subject: "Notebooks are back in stock",
    preview: "The dotted A5 you asked about is available again.",
    time: "Dec 15",
    body: ["The dotted A5 you asked about is available again.", "We put two aside for you until Friday."],
  },
];

/** Newest first, as in a real inbox. */
export const pigeonThreads: readonly PigeonThread[] = [
  ...featured.slice(0, 2),
  ...today,
  ...featured.slice(2, 3),
  ...earlier.slice(0, 2),
  ...featured.slice(3, 4),
  ...earlier.slice(2, 3),
  ...featured.slice(4),
  ...earlier.slice(3),
];
