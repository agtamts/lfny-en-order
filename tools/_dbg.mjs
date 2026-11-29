
import { loadSNL } from "./lib.mjs";
import { playlistItems, playlistMap } from "./data.mjs";
const SNL = loadSNL();
const map = playlistMap(51);
const videos = playlistItems(map["51/12"].pid);
videos.forEach((v,i)=>console.log(`${i.toString().padStart(2)} "${v.title}"  →  clean="${v.clean}"`));
