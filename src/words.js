// Copyright 2026 Eugeniusz-Gienek
// SPDX-License-Identifier: GPL-3.0-or-later

export const INSTALL = "https://github.com/Eugeniusz-Gienek/kodi-addons#installing-the-repository";

export const text = (key, ...values) => browser.i18n.getMessage(key, values.map(String)) || key;

/** Fills in a page's words: data-text and data-title name them */
export function fillIn(root = document) {
  document.documentElement.lang = browser.i18n.getUILanguage();
  for (const e of root.querySelectorAll("[data-text]")) e.textContent = text(e.dataset.text);
  for (const e of root.querySelectorAll("[data-title]")) {
    e.title = text(e.dataset.title);
    e.setAttribute("aria-label", e.title);
  }
}

/** [what's wrong, what helps] */
export function troubleText({ kind, detail }) {
  const known = ["setup", "permission", "unreachable", "httpsonly", "login", "notkodi", "missing", "disabled", "old", "starting",
    "silent", "engine", "cancelled", "link"];
  const name = known.includes(kind) ? kind : "other";
  return [text("trouble_" + name, detail || ""), text("fix_" + name, detail || "")];
}

/** The button that helps with it: settings, useIp (on the settings page), install, turnOn or
 *  retry */
export function fixFor(kind) {
  if (kind === "link") return "";
  return { setup: "settings", permission: "settings", httpsonly: "useIp", login: "settings", notkodi: "settings", missing: "install",
    disabled: "turnOn" }[kind] || "retry";
}

const STEPS = ["looking", "video", "audio", "convert", "repack", "tagging", "library", "sent"];

export function stepText(job) {
  if (job.state === "waiting") return text("waiting");
  const step = STEPS.includes(job.step) ? text("step_" + job.step) : job.step || text("step_looking"); // mvget's words
  return job.percent >= 0 ? `${step}, ${job.percent}%` : step;
}

export function make(tag, className, content) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (content !== undefined) e.textContent = content;
  return e;
}
