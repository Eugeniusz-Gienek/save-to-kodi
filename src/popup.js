// Copyright 2026 Eugeniusz-Gienek
// SPDX-License-Identifier: GPL-3.0-or-later

import { Kodi, Trouble, settings } from "./kodi.js";
import { linkTo, titleOf, videoId } from "./youtube.js";
import { INSTALL, fillIn, fixFor, make, stepText, text, troubleText } from "./words.js";

const $ = (selector) => document.querySelector(selector);
const RECENT = 3;

let kodi = null;
let video = null; // the open tab's: {id, url, title}
let state = { is: "looking" }; // of that video: looking, offer, asking, folder, following, saved, trouble, none
let shownNow = "";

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
  if (id) video = { id, url: linkTo(id), title: titleOf(tab.title) };
  if (!chosen.address) {
    show({ is: "trouble", trouble: { kind: "setup" } });
    return;
  }
  kodi = new Kodi(chosen);
  if (!video) show({ is: "none" });
  else if (chosen.oneClick) await save();
  else show({ is: "offer" });
  watch();
}

async function save(again = false) {
  show({ is: "asking" });
  const { answer, trouble } = await browser.runtime.sendMessage({
    do: "save", video: { url: video.url, title: video.title, again },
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
      if (e instanceof Trouble && ["none", "offer", "following"].includes(state.is)) {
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
function draw({ job = null, done = null }) {
  const parts = [];
  if (video && state.is !== "none") parts.push(make("h1", "", job?.title || done?.file || video.title || video.id));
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
  const now = JSON.stringify([state, job, done]);
  if (now === shownNow) return;
  shownNow = now;
  $("#now").replaceChildren(...parts);
  // Its own way to the settings, unless there's a button for that already
  $("footer").hidden = state.is === "trouble" && ["settings", "useIp"].includes(fixFor(state.trouble.kind));
}

function retry() {
  if (video) save();
  else show({ is: "none" });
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
    const off = button("takeOffShort", () => cancel(job), "small");
    off.title = text(job.state === "saving" ? "stop" : "takeOff");
    off.setAttribute("aria-label", off.title + ": " + job.title);
    row.append(words, off);
    return row;
  });
  list($("#done"), queue.done.filter((j) => !mine(j) && j.state !== "cancelled").slice(0, RECENT), (job) => {
    const row = make("li");
    const words = make("div", "words");
    const good = job.state === "done" && job.in_library !== false;
    words.append(make("b", "", job.file || job.title),
      make("span", good ? "good" : "bad", good ? text("saved") : job.message || text("trouble_other")));
    row.append(words);
    return row;
  });
}

function list(section, jobs, row) {
  const now = JSON.stringify(jobs);
  if (section.dataset.shown === now) return;
  section.dataset.shown = now;
  section.hidden = !jobs.length;
  section.querySelector("ul").replaceChildren(...jobs.map(row));
}
