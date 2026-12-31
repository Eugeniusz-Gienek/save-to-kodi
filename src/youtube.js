// Copyright 2026 Eugeniusz-Gienek
// SPDX-License-Identifier: GPL-3.0-or-later

const ID = /^[A-Za-z0-9_-]{11}$/;

/** The id of the video a link leads to, or null */
export function videoId(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const path = url.pathname.split("/").filter(Boolean);
  let id = null;
  if (/^(www\.)?youtu\.be$/.test(url.hostname)) {
    id = path[0];
  } else if (/(^|\.)youtube(-nocookie)?\.com$/.test(url.hostname)) {
    if (path[0] === "watch") id = url.searchParams.get("v");
    else if (["shorts", "live", "embed", "v"].includes(path[0])) id = path[1];
  }
  return id && ID.test(id) ? id : null;
}

/** What a video is called, from its tab's title: "(3) Band - Song - YouTube" is "Band - Song"; "" when it doesn't say.
 *  Only to have something to show: after going from one video to the next, YouTube changes the address at once and the
 *  tab's title seconds later, so it may be the last video's. */
export function titleOf(tabTitle) {
  const title = (tabTitle || "").replace(/^\(\d+\+?\)\s*/, "").replace(/\s*[-|]\s*YouTube( Music)?$/, "").trim();
  return /^YouTube( Music)?$/.test(title) || /^(https?:\/\/)?(www\.|music\.)?youtu/.test(title) ? "" : title;
}

export const linkTo = (id) => "https://www.youtube.com/watch?v=" + id;

/** The title of the video with that id as the page's player has it, "" when it doesn't tell. The player gives id and
 *  title together; while it still has the last video, it gets a moment to load this one. */
export async function titleFromPlayer(tabId, id) {
  for (let tries = 0; tries < 6; tries++) {
    if (tries) await new Promise((done) => setTimeout(done, 300));
    let told = null;
    try {
      [{ result: told }] = await browser.scripting.executeScript({
        target: { tabId },
        world: "MAIN", // the player's own functions aren't visible otherwise
        func: () => {
          const data = document.querySelector("#movie_player, #shorts-player")?.getVideoData?.();
          return data ? { id: String(data.video_id), title: String(data.title || "") } : null;
        },
      });
    } catch {
      return ""; // no access to that tab
    }
    if (!told) return "";
    if (told.id === id && told.title) return told.title;
  }
  return "";
}
