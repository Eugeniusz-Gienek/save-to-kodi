// Copyright 2026 Eugeniusz-Gienek
// SPDX-License-Identifier: GPL-3.0-or-later

import { Kodi, Trouble, normalAddress, origin, settings } from "./kodi.js";
import { INSTALL, fillIn, fixFor, make, text, troubleText } from "./words.js";

const $ = (selector) => document.querySelector(selector);

fillIn();
settings().then((s) => {
  $("#address").value = s.address;
  $("#user").value = s.user;
  $("#password").value = s.password;
  $("#oneClick").checked = s.oneClick;
  if (s.address) check(); // whoever comes here from a problem sees it, with what helps
});
browser.commands.getAll().then(([command]) => {
  $("#shortcut").textContent = command?.shortcut ? text("howShortcut", command.shortcut) : text("howNoShortcut");
});

$("#oneClick").addEventListener("change", (e) => browser.storage.local.set({ oneClick: e.target.checked }));

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const address = normalAddress($("#address").value);
  if (!address) {
    result("bad", text("badAddress"));
    return;
  }
  // Firefox only asks right after the click, so before anything that takes time
  const allowed = await browser.permissions.request({ origins: [origin(address)] });
  $("#address").value = address;
  await browser.storage.local.set({ address, user: $("#user").value.trim(), password: $("#password").value });
  if (allowed) check();
  else trouble({ kind: "permission", detail: new URL(address).hostname });
});

async function check() {
  result("hint", text("checking"));
  try {
    const kodi = await Kodi.fromSettings();
    const { name } = await kodi.call("Application.GetProperties", { properties: ["name"] });
    const version = await kodi.receiver();
    result("good", text("works", name, version));
  } catch (e) {
    trouble(e instanceof Trouble ? e : { kind: "other", detail: e.message });
  }
}

function trouble(t) {
  const [wrong, help] = troubleText(t);
  const fix = fixFor(t.kind);
  let action = null;
  if (fix === "useIp") {
    action = make("button", "primary", text("useIp", new URL(t.detail).host));
    action.addEventListener("click", () => {
      $("#address").value = t.detail;
      $("form").requestSubmit(); // still within the click, so Firefox may ask
    });
  } else if (fix === "install") {
    action = make("a", "", text("howToInstall"));
    Object.assign(action, { href: INSTALL, target: "_blank", rel: "noreferrer" });
  } else if (fix === "turnOn") {
    action = make("button", "", text("turnOn"));
    action.addEventListener("click", async () => {
      result("hint", text("checking"));
      const kodi = await Kodi.fromSettings();
      await kodi.turnReceiverOn().catch(() => {});
      await new Promise((done) => setTimeout(done, 5000));
      check();
    });
  }
  result("bad", wrong, help, action);
}

function result(className, words, help, action) {
  const parts = [make("p", className, words)];
  if (help) parts.push(make("p", "", help));
  if (action) parts.push(action);
  $("#result").replaceChildren(...parts);
}
