// Copyright 2026 Eugeniusz-Gienek
// SPDX-License-Identifier: GPL-3.0-or-later

import { Kodi, Trouble, settings } from "./kodi.js";
import { titleFromPlayer, titleOf, videoId } from "./youtube.js";
import { INSTALL, fillIn, fixFor, make, stepText, text, troubleText } from "./words.js";

const $ = (selector) => document.querySelector(selector);

let kodi = null;
let video = null; // the open tab's: {id, tabId, title}
let state = { is: "looking" }; // of that video: looking (at Kodi), offer, asking, folder, following, saved, trouble, none
let wanted = false; // the download was asked for, so once what was in its way is gone it goes on
let shownNow = "";
let drawn = {}; // that video's save as last heard from Kodi: {job, done}

// Tells the background that somebody's looking, so it leaves out the notes
const port = browser.runtime.connect({ name: "popup" });
port.onMessage.addListener((message) => message.folder && state.is === "asking" && show({ is: "folder" }));

fillIn();
$("#settings").addEventListener("click", openSettings);
start();

async function start() {
  const chosen = await settings();
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const id = tab && videoId(tab.url);
  if (id) {
    video = { id, tabId: tab.id, title: "" };
    titleFromPlayer(tab.id, id).then((title) => {
      video.title = title;
      if (title) draw(drawn);
      else followTabTitle();
    });
  }
  if (!chosen.address) {
    show({ is: "trouble", trouble: { kind: "setup" } });
    return;
  }
  kodi = new Kodi(chosen);
  if (!video) show({ is: "none" });
  else if (chosen.oneClick) await save();
  else await look();
  watch();
}

/** What there is to do about the open video: nothing yet, it's on its way, or in the library already */
async function look() {
  show({ is: "looking" });
  try {
    await kodi.receiver();
    const queue = await kodi.queue();
    const job = queue.jobs.find((j) => j.video_id === video.id);
    const done = queue.done.find((j) => j.video_id === video.id && j.state === "done");
    if (job) show({ is: "following", id: job.id });
    else if (done) show({ is: "saved", file: done.file || done.title });
    else show({ is: "offer" });
    showQueue(queue);
  } catch (e) {
    show({ is: "trouble", trouble: { kind: e instanceof Trouble ? e.kind : "other", detail: e.detail || e.message } });
  }
}

/** The player doesn't tell the title: the tab's then, which may still be the last video's for some seconds */
async function followTabTitle() {
  for (;;) {
    const tab = await browser.tabs.get(video.tabId).catch(() => null);
    if (!tab || videoId(tab.url) !== video.id) return;
    video.title = titleOf(tab.title);
    draw(drawn);
    await new Promise((done) => setTimeout(done, 1000));
  }
}

async function save(again = false) {
  wanted = true;
  show({ is: "asking" });
  const { answer, trouble } = await browser.runtime.sendMessage({
    do: "save", video: { id: video.id, tabId: video.tabId, again },
  });
  if (trouble) show({ is: "trouble", trouble });
  else if (answer.answer === "saved") show({ is: "saved", file: answer.file });
  else show({ is: "following", id: answer.id });
}

async function watch() {
  for (;;) {
    try {
      showQueue(await kodi.queue());
    } catch (e) {
      if (e instanceof Trouble && ["none", "offer", "following", "saved"].includes(state.is)) {
        show({ is: "trouble", trouble: { kind: e.kind, detail: e.detail } });
      }
    }
    await new Promise((done) => setTimeout(done, 1000));
  }
}

function openSettings() {
  browser.runtime.openOptionsPage();
  window.close();
}

function button(key, action, className = "") {
  const b = make("button", className, text(key));
  b.addEventListener("click", action);
  return b;
}

function show(next) {
  state = next;
  if (state.is !== "following") draw({});
}

/** The part about the open tab. job: its save as Kodi tells it, while there is one */
function draw(news) {
  drawn = news;
  const { job = null, done = null } = news;
  const parts = [];
  // Kodi calls it by its id when YouTube didn't tell the title
  const names = [done?.file, job?.title, done?.title].filter((name) => name && name !== video?.id);
  if (video && state.is !== "none") parts.push(make("h1", "", names[0] || video.title || "…"));
  const say = (words, className) => parts.push(make("p", className, words));
  const buttons = [];
  switch (state.is) {
    case "none":
      parts.push(make("h1", "", text("noVideo")));
      say(text("noVideoHint"), "hint");
      break;
    case "offer":
      buttons.push(button("save", () => save(), "primary"));
      break;
    case "looking":
    case "asking":
      say(text("asking"), "hint");
      break;
    case "folder":
      say(text("folder"), "attention");
      break;
    case "saved":
      say(text("savedBefore", state.file), "good");
      buttons.push(button("saveAgain", () => save(true)));
      break;
    case "trouble": {
      const [wrong, help] = troubleText(state.trouble);
      say(wrong, state.trouble.kind === "setup" ? "attention" : "bad");
      if (help) say(help, "hint");
      const fix = fixFor(state.trouble.kind).replace("useIp", "settings");
      if (fix === "settings") buttons.push(button("openSettings", openSettings, "primary"));
      if (fix === "install") buttons.push(button("howToInstall", () => {
        browser.tabs.create({ url: INSTALL });
        window.close();
      }, "primary"));
      if (fix === "turnOn") buttons.push(button("turnOn", turnOn, "primary"));
      if (fix && fix !== "settings" && fix !== "turnOn") buttons.push(button("tryAgain", retry));
      break;
    }
    case "following":
      if (job) {
        say(stepText(job), "");
        const bar = make("progress");
        if (job.state === "saving" && job.percent >= 0) Object.assign(bar, { max: 100, value: job.percent });
        if (job.state === "saving") parts.push(bar);
        buttons.push(button(job.state === "saving" ? "stop" : "takeOff", () => cancel(job)));
      } else if (done) {
        const good = done.state === "done" && done.in_library !== false;
        say(good ? text("saved") : done.state === "cancelled" ? text("stopped") : done.message || text("trouble_other"),
          good ? "good" : done.state === "cancelled" ? "hint" : "bad");
        if (done.state !== "done") buttons.push(button("tryAgain", () => save()));
      } else {
        say(text("asking"), "hint");
      }
      break;
  }
  if (buttons.length) {
    const row = make("div", "buttons");
    row.append(...buttons);
    parts.push(row);
  }
  // Drawn again only when something changed, or a button would go away under the pointer
  const now = JSON.stringify([state, job, done, video?.title]);
  if (now === shownNow) return;
  shownNow = now;
  const focused = document.activeElement;
  const free = !focused || focused === document.body || $("#now").contains(focused);
  $("#now").replaceChildren(...parts);
  if (free) $("#now .primary")?.focus({ focusVisible: false }); // Tab and Enter are enough then
  // Its own way to the settings, unless there's a button for that already
  $("footer").hidden = state.is === "trouble" && ["settings", "useIp"].includes(fixFor(state.trouble.kind));
}

function retry() {
  if (!video) show({ is: "none" });
  else if (wanted) save();
  else look();
}

async function turnOn() {
  show({ is: "asking" });
  try {
    await kodi.turnReceiverOn();
    for (let i = 0; i < 20; i++) {
      await new Promise((done) => setTimeout(done, 500));
      if ((await kodi.told("ytcast.version"))[0]) break;
    }
  } catch {
    // the next try says what's wrong
  }
  retry();
}

async function cancel(job) {
  await kodi.cancel(job.id).catch(() => {});
}

function showQueue(queue) {
  const mine = (j) => state.is === "following" && j.id === state.id && j.video_id === video.id;
  if (state.is === "following") draw({ job: queue.jobs.find(mine), done: queue.done.find(mine) });
  list($("#waiting"), queue.jobs.filter((j) => !mine(j)), (job) => {
    const row = make("li");
    const words = make("div", "words");
    words.append(make("b", "", job.title), make("span", "hint", stepText(job)));
    const off = button(job.state === "saving" ? "stop" : "takeOffShort", () => cancel(job), "small");
    off.title = text(job.state === "saving" ? "stop" : "takeOff");
    off.setAttribute("aria-label", off.title + ": " + job.title);
    row.append(words, off);
    return row;
  });
  const finished = queue.done.filter((j) => j.state !== "cancelled" && !(mine(j) && state.is === "following"));
  list($("#done"), finished, (job) => {
    const row = make("li");
    const words = make("div", "words");
    const good = job.state === "done" && job.in_library !== false;
    words.append(make("b", "", job.file || job.title),
      make("span", good ? "good" : "bad", good ? text("saved") : job.message || text("trouble_other")));
    row.append(words);
    if (job.at) row.append(make("time", "hint", timeOf(job.at)));
    return row;
  });
  $("#done").hidden = false; // also when empty, saying so
  $("#nothing").hidden = finished.length > 0;
}

/** "03:29", with the day when that wasn't today */
function timeOf(seconds) {
  const at = new Date(seconds * 1000);
  const today = at.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(browser.i18n.getUILanguage(), {
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(today ? {} : { day: "numeric", month: "short" }),
  }).format(at);
}

function list(section, jobs, row) {
  const now = JSON.stringify(jobs);
  if (section.dataset.shown === now) return;
  section.dataset.shown = now;
  section.hidden = !jobs.length;
  section.querySelector("ul").replaceChildren(...jobs.map(row));
}
