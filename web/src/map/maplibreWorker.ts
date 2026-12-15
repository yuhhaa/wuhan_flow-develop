import { setWorkerUrl } from "maplibre-gl";
import url from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

// Each independently loaded map entry needs the production worker asset URL.
setWorkerUrl(url);
