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

/** What a video is called, from its tab's title: "(3) Band - Song - YouTube" is "Band - Song"; "" when it doesn't say */
export function titleOf(tabTitle) {
  const title = (tabTitle || "").replace(/^\(\d+\+?\)\s*/, "").replace(/\s*[-|]\s*YouTube( Music)?$/, "").trim();
  return /^YouTube( Music)?$/.test(title) || /^(https?:\/\/)?(www\.|music\.)?youtu/.test(title) ? "" : title;
}

export const linkTo = (id) => "https://www.youtube.com/watch?v=" + id;
