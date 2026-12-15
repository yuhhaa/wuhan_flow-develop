import type { Map } from "maplibre-gl";
/** Native handlers own the same camera used by interleaved deck.gl. */
export function enableCameraGestures(map: Map) {
  map.dragPan.enable();
  map.scrollZoom.enable();
  map.dragRotate.enable();
  map.setMaxPitch(60);
  const suppressMapMenu = (event: MouseEvent) => event.preventDefault();
  map.getCanvas().addEventListener("contextmenu", suppressMapMenu);
  return () =>
    map.getCanvas().removeEventListener("contextmenu", suppressMapMenu);
}
