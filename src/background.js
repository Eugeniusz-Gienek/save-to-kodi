// Copyright 2026 Eugeniusz-Gienek
// SPDX-License-Identifier: GPL-3.0-or-later

// Asks Kodi for the saves, so they get there even when the popup closes right after the click; then follows them for
// the number on the button and the note at the end. Kodi goes on by itself when Firefox is closed.

import { Kodi, Trouble, settings } from "./kodi.js";
import { linkTo, titleFromPlayer, videoId } from "./youtube.js";
import { text, troubleText } from "./words.js";

const LINKS = ["youtube.com/watch*", "youtube.com/shorts/*", "youtube.com/live/*", "youtu.be/*"]
  .flatMap((p) => ["*://" + p, "*://*." + p]);
const LOOK_EVERY = 2500;
const GIVE_UP_AFTER = 5 * 60000; // Kodi not answering for that long
const popups = new Set();
let following = null;

// --- asking for a save, from the popup or the menu

/** video: {id, tabId (where it's open, if it is), again}. Without a title for sure, Kodi asks YouTube for it. */
async function save({ id, tabId, again = false }) {
  const kodi = await Kodi.fromSettings();
  const title = tabId === undefined ? "" : await titleFromPlayer(tabId, id);
  const answer = await kodi.save({ url: linkTo(id), title, again }, () => {
    for (const popup of popups) popup.postMessage({ folder: true });
    if (!popups.size) note("folder", text("noteFolderTitle"), text("folder"));
  });
  if (answer.answer !== "saved") {
    await track({ id: answer.id, video: id });
    follow();
  }
  return answer;
}

browser.runtime.onConnect.addListener((port) => {
  if (port.name !== "popup") return;
  popups.add(port);
  port.onDisconnect.addListener(() => popups.delete(port));
});

browser.runtime.onMessage.addListener(async (message) => {
  if (message.do !== "save") return undefined;
  try {
    return { answer: await save(message.video) };
  } catch (e) {
    const trouble = { kind: e instanceof Trouble ? e.kind : "other", detail: e.detail || e.message };
    if (!popups.size) note("trouble", text("noteFailedTitle"), troubleText(trouble).join(" "));
    return { trouble };
  }
});

// --- the menu on links and tabs

// Not only when installed: Firefox doesn't say so when the extension was put into its program folder. Firefox keeps the
// items, so mostly they're there already, which is what lastError says then.
for (const item of [
  { id: "link", contexts: ["link"], targetUrlPatterns: LINKS },
  { id: "tab", contexts: ["tab"], documentUrlPatterns: LINKS },
]) {
  browser.menus.create({ ...item, title: text("menu") }, () => void browser.runtime.lastError);
}
browser.runtime.onStartup.addListener(() => {}); // so this page runs, and makes them, when Firefox starts

browser.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") browser.runtime.openOptionsPage();
});

browser.menus.onClicked.addListener(async (info, tab) => {
  const id = videoId(info.menuItemId === "link" ? info.linkUrl : tab.url);
  if (!id) return;
  // A link's own text isn't used as the title: it's often just the length of the video
  const video = { id, tabId: info.menuItemId === "tab" ? tab.id : undefined };
  try {
    const answer = await save(video);
    if (answer.answer === "saved") {
      await browser.storage.session.set({ again: video });
      note("again", text("noteSavedBeforeTitle"), text("noteSavedBefore", answer.file));
    } else if (answer.answer === "duplicate") {
      note("asked", text("noteAskedTitle"), text("noteDuplicate"));
    } else {
      note("asked", text("noteAskedTitle"), answer.ahead ? text("noteWaiting", answer.ahead) : text("noteStarted"));
    }
  } catch (e) {
    const trouble = { kind: e instanceof Trouble ? e.kind : "other", detail: e.detail || e.message };
    note("trouble", text("noteFailedTitle"), troubleText(trouble).join(" "));
  }
});

function note(id, title, message) {
  return browser.notifications.create(id, {
    type: "basic", iconUrl: browser.runtime.getURL("icons/icon.svg"), title, message,
  });
}

browser.notifications.onClicked.addListener(async (id) => {
  browser.notifications.clear(id);
  if (id === "trouble") {
    browser.runtime.openOptionsPage();
  } else if (id === "again") {
    const { again } = await browser.storage.session.get("again");
    if (!again) return;
    try {
      await save({ ...again, again: true });
    } catch (e) {
      note("trouble", text("noteFailedTitle"),
        troubleText({ kind: e instanceof Trouble ? e.kind : "other", detail: e.detail || e.message }).join(" "));
    }
  }
});

// --- following the saves asked for from here

const tracked = async () => (await browser.storage.session.get({ tracked: [] })).tracked;

async function track(job) {
  const jobs = (await tracked()).filter((j) => j.video !== job.video);
  await browser.storage.session.set({ tracked: [...jobs, job] });
  await browser.alarms.create("follow", { periodInMinutes: 0.5 }); // Firefox may put this page to sleep meanwhile
}

function follow() {
  following ??= look().finally(() => {
    following = null;
  });
  return following;
}

browser.alarms.onAlarm.addListener(follow);

async function look() {
  let answered = Date.now();
  for (;;) {
    const jobs = await tracked();
    if (!jobs.length) break;
    try {
      const kodi = await Kodi.fromSettings();
      const queue = await kodi.queue();
      answered = Date.now();
      const here = (list, job) => list.find((j) => j.id === job.id && j.video_id === job.video);
      const left = jobs.filter((job) => here(queue.jobs, job));
      for (const job of jobs) {
        const done = here(queue.done, job);
        if (done && !left.includes(job)) finished(done);
      }
      // Asked for while this looked: those stay for the next look
      const now = await tracked();
      await browser.storage.session.set({
        tracked: now.filter((j) => left.some((l) => l.video === j.video) || !jobs.some((l) => l.video === j.video)),
      });
      badge(queue.jobs.find((j) => left.some((l) => l.id === j.id)));
    } catch {
      if (Date.now() - answered > GIVE_UP_AFTER) {
        await browser.storage.session.set({ tracked: [] });
        break;
      }
    }
    await new Promise((done) => setTimeout(done, LOOK_EVERY));
  }
  badge(null);
  await browser.alarms.clear("follow");
}

function finished(job) {
  if (popups.size || job.state === "cancelled") return; // seen there, or done on purpose
  const good = job.state === "done" && job.in_library !== false;
  note("done-" + job.id, text(good ? "noteDoneTitle" : job.state === "done" ? "noteHalfTitle" : "noteFailedTitle"),
    good ? job.file || job.title : job.message || job.title); // what else there is to say, Kodi said in its words
}

function badge(job) {
  const running = job && job.state === "saving";
  browser.action.setBadgeBackgroundColor({ color: "#0b6b8a" });
  browser.action.setBadgeTextColor({ color: "#ffffff" });
  browser.action.setBadgeText({ text: !job ? "" : running && job.percent >= 0 ? String(job.percent) : "…" });
}

settings().then(() => tracked()).then((jobs) => jobs.length && follow());
