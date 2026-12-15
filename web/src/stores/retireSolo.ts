/** Retire only vehicle-isolation parameters. Geographic focus and queries stay. */
export function retireSolo(search: string) {
  const params = new URLSearchParams(search);
  for (const key of [
    "solo",
    "soloVehicle",
    "selectedDemoVehicle",
    "focusVehicle",
    "followVehicle",
  ])
    params.delete(key);
  for (const key of ["mode", "view", "focus"]) {
    if (
      ["solo", "single", "single-vehicle", "follow"].includes(
        params.get(key) || "",
      )
    )
      params.delete(key);
  }
  return params.toString();
}
